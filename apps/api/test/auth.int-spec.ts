import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createFirstAdmin, type FirstAdmin } from '../scripts/create-first-admin.ts';
import { createOpenApiDocument } from '../src/app.setup.js';
import { loadConfig } from '../src/platform/config/app-config.js';
import { hashPassword } from '../src/platform/auth/password.js';
import { startTestApp, WEB_ORIGIN } from './support/test-app.ts';
import { createTestDatabase, type TestDatabase } from './support/test-database.ts';

const { organizationId } = loadConfig({});
const PASSWORD = 'kopi pagi di gudang';
const NEW_PASSWORD = 'teh sore di kantor';

const firstAdmin: FirstAdmin = {
  organizationId,
  organizationCode: 'MNM',
  organizationName: 'Organisasi Uji',
  username: 'admin',
  displayName: 'Admin Uji',
};

let db: TestDatabase;
let admin: Client;
let app: INestApplication<Server>;
let passwordHash: string;
let temporaryPassword: string;
let userId: string;

beforeAll(async () => {
  db = await createTestDatabase();
  temporaryPassword = await createFirstAdmin(db.migration, firstAdmin);
  passwordHash = await hashPassword(PASSWORD);
  admin = new Client({ connectionString: db.admin });
  await admin.connect();
  app = await startTestApp(db.app);
});

afterAll(async () => {
  await app?.close();
  await admin?.end();
});

beforeEach(async () => {
  await admin.query('truncate audit.event, core.session, core.app_user cascade');
  const { rows } = await admin.query<{ id: string }>(
    `insert into core.app_user
       (organization_id, username, display_name, password_hash, must_change_password)
     values ($1, 'budi', 'Budi Uji', $2, false) returning id`,
    [organizationId, passwordHash],
  );
  userId = rows[0]!.id;
});

const post = (path: string, body: object = {}, cookie = '') =>
  request(app.getHttpServer())
    .post(`/api/v1/auth/${path}`)
    .set('Origin', WEB_ORIGIN)
    .set('Cookie', cookie)
    .send(body);

const login = (password = PASSWORD, username = 'budi') => post('login', { username, password });

const me = (cookie = '') =>
  request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', cookie);

const cookieOf = (response: request.Response) => response.get('Set-Cookie')![0]!;

const loginCookie = async () => cookieOf(await login().expect(204)).split(';')[0]!;

const auditActions = async () => {
  const { rows } = await admin.query<{ action: string }>(
    'select action from audit.event order by occurred_at, id',
  );
  return rows.map((row) => row.action);
};

describe('login dan sesi', () => {
  it('memasang cookie yang tidak bisa dibaca JavaScript, lalu mengenali user', async () => {
    const response = await login(PASSWORD, '  BUDI ').expect(204);
    expect(cookieOf(response)).toMatch(
      /^mbms_session=[\w-]{43};.*Path=\/;.*HttpOnly; SameSite=Lax/,
    );
    expect(response.headers['cache-control']).toBe('no-store');

    const { body } = await me(cookieOf(response).split(';')[0]).expect(200);
    expect(body).toEqual({
      id: userId,
      username: 'budi',
      displayName: 'Budi Uji',
      mustChangePassword: false,
      roles: [],
      permissions: [],
    });
    expect(await auditActions()).toEqual(['auth.login.succeeded']);
  });

  it('tidak menyimpan token asli di database', async () => {
    const token = (await loginCookie()).split('=')[1]!;
    const { rows } = await admin.query('select row_to_json(s)::text as row from core.session s');
    expect(rows).toHaveLength(1);
    expect(rows[0].row).not.toContain(token);
    expect(rows[0].row).not.toContain(Buffer.from(token).toString('hex'));
  });

  it('logout mengakhiri sesi di server, bukan hanya menghapus cookie', async () => {
    const cookie = await loginCookie();
    await post('logout', {}, cookie).expect(204);
    await me(cookie).expect(401);
  });

  it.each([
    ['tanpa aktivitas 30 menit', `last_seen_at = now() - interval '30 minutes'`],
    ['lewat 8 jam', `expires_at = now()`],
  ])('sesi berakhir: %s', async (_, change) => {
    const cookie = await loginCookie();
    await admin.query(`update core.session set ${change}`);
    await me(cookie).expect(401);
  });

  it('sesi berlaku tepat 8 jam dan diperpanjang oleh aktivitas', async () => {
    const cookie = await loginCookie();
    await admin.query(`update core.session set last_seen_at = now() - interval '29 minutes'`);
    await me(cookie).expect(200);
    const { rows } = await admin.query(
      `select last_seen_at > now() - interval '1 minute' as fresh,
              extract(epoch from expires_at - created_at)::int as lifetime from core.session`,
    );
    expect(rows).toEqual([{ fresh: true, lifetime: 8 * 3600 }]);
  });

  it('user yang dinonaktifkan langsung kehilangan akses dan tidak bisa login', async () => {
    const cookie = await loginCookie();
    await admin.query('update core.app_user set active = false');
    await me(cookie).expect(401);
    await login().expect(401);
  });
});

describe('pembatasan percobaan', () => {
  it('menjawab sama untuk password salah, username tak dikenal, dan akun terkunci', async () => {
    const wrong = await login('salah').expect(401);
    const unknown = await login('salah', 'tidakada').expect(401);
    await admin.query(`update core.app_user set locked_until = now() + interval '1 minute'`);
    const locked = await login().expect(401);
    const answer = ({ body }: request.Response) => ({ ...body, correlationId: undefined });
    expect(answer(unknown)).toEqual(answer(wrong));
    expect(answer(locked)).toEqual(answer(wrong));
    expect(wrong.get('Set-Cookie')).toBeUndefined();
  });

  it('mengunci setelah 5 kali gagal, lalu membuka lagi setelah waktunya lewat', async () => {
    for (let i = 0; i < 5; i++) await login('salah').expect(401);
    await login().expect(401);
    const { rows } = await admin.query(
      `select round(extract(epoch from locked_until - now()) / 60)::int as minutes from core.app_user`,
    );
    expect(rows).toEqual([{ minutes: 15 }]);

    await admin.query('update core.app_user set locked_until = now()');
    await login('salah').expect(401);
    await login().expect(204);
  });

  it('login berhasil di percobaan ke-5 menghapus hitungan', async () => {
    for (let i = 0; i < 4; i++) await login('salah').expect(401);
    await login().expect(204);
    for (let i = 0; i < 4; i++) await login('salah').expect(401);
    await login().expect(204);
  });

  it('tebakan bersamaan tidak bisa melewati batas 5', async () => {
    await Promise.all(Array.from({ length: 30 }, () => login('salah').expect(401)));
    const { rows } = await admin.query(
      `select details ->> 'reason' as reason, count(*)::int as n from audit.event group by 1 order by 1`,
    );
    expect(rows).toEqual([
      { reason: 'locked_or_inactive', n: 25 },
      { reason: 'password', n: 5 },
    ]);
  });

  it('membatasi per alamat IP setelah 50 kali gagal', async () => {
    await admin.query(
      `insert into audit.event (organization_id, action, ip, correlation_id)
       select $1, 'auth.login.failed', '203.0.113.7', uuidv7() from generate_series(1, 50)`,
      [organizationId],
    );
    const from = (ip: string) => login().set('X-Forwarded-For', ip);
    const blocked = await from('203.0.113.7').expect(429);
    expect(blocked.body.code).toBe('TOO_MANY_ATTEMPTS');
    await from('203.0.113.8').expect(204);
  });

  it('username yang tidak dikenal tidak masuk ke audit', async () => {
    await login('x', 'password-salah-kolom').expect(401);
    const { rows } = await admin.query('select row_to_json(e)::text as row from audit.event e');
    expect(rows).toHaveLength(1);
    expect(rows[0].row).not.toContain('password-salah-kolom');
  });
});

describe('ganti password', () => {
  const change = (cookie: string, currentPassword: string, newPassword: string) =>
    post('change-password', { currentPassword, newPassword }, cookie);

  it('mengakhiri semua sesi lama dan memberi sesi baru', async () => {
    const [thisDevice, otherDevice] = [await loginCookie(), await loginCookie()];
    const response = await change(thisDevice, PASSWORD, NEW_PASSWORD).expect(204);
    await me(thisDevice).expect(401);
    await me(otherDevice).expect(401);
    await me(cookieOf(response).split(';')[0]).expect(200);
    await login(PASSWORD).expect(401);
    await login(NEW_PASSWORD).expect(204);
  });

  it('menolak password sekarang yang salah, dan ikut mengunci setelah 5 kali', async () => {
    const cookie = await loginCookie();
    for (let i = 0; i < 5; i++) {
      const { body } = await change(cookie, 'salah', NEW_PASSWORD).expect(400);
      expect(body.code).toBe('CURRENT_PASSWORD_INVALID');
    }
    await change(cookie, PASSWORD, NEW_PASSWORD).expect(400);
  });

  it.each([
    ['terlalu pendek', 'pendek12345'],
    ['sama dengan yang lama', PASSWORD],
    ['memuat username', 'ini-budi-gudang'],
  ])('menolak password baru yang %s', async (_, password) => {
    const { body } = await change(await loginCookie(), PASSWORD, password).expect(400);
    expect(body.code).toBe('PASSWORD_REJECTED');
  });
});

describe('perlindungan bawaan', () => {
  it('semua endpoint menolak request tanpa sesi, kecuali yang sengaja dibuka', async () => {
    const open: string[] = [];
    for (const [path, methods] of Object.entries(createOpenApiDocument(app).paths)) {
      for (const method of Object.keys(methods) as ('get' | 'post' | 'put')[]) {
        const response = await request(app.getHttpServer())
          [method](path)
          .set('Origin', WEB_ORIGIN)
          .send({});
        if (response.body.code !== 'SESSION_REQUIRED') open.push(`${method} ${path}`);
      }
    }
    expect(open.sort()).toEqual([
      'get /api/v1/health/live',
      'get /api/v1/health/ready',
      'post /api/v1/auth/login',
    ]);
  });

  it.each([undefined, 'https://situs-lain.contoh', 'null'])(
    'menolak perubahan data dari origin %s',
    async (origin) => {
      const cookie = await loginCookie();
      const logout = request(app.getHttpServer()).post('/api/v1/auth/logout').set('Cookie', cookie);
      if (origin) logout.set('Origin', origin);
      const { body } = await logout.expect(403);
      expect(body.code).toBe('ORIGIN_REJECTED');
      await me(cookie).expect(200);
    },
  );

  it('role runtime tidak bisa mengubah atau menghapus audit', async () => {
    const runtime = new Client({ connectionString: db.app });
    await runtime.connect();
    await expect(runtime.query(`update audit.event set action = 'x'`)).rejects.toThrow('denied');
    await expect(runtime.query('delete from audit.event')).rejects.toThrow('denied');
    await runtime.end();
  });
});

describe('admin pertama', () => {
  it('wajib ganti password sebelum memakai endpoint lain, dan hanya bisa dibuat sekali', async () => {
    await admin.query('truncate audit.event, core.session, core.app_user cascade');
    const attempts = await Promise.allSettled(
      Array.from({ length: 3 }, () => createFirstAdmin(db.migration, firstAdmin)),
    );
    const created = attempts.filter((attempt) => attempt.status === 'fulfilled');
    expect(created).toHaveLength(1);
    expect(temporaryPassword).not.toBe(created[0]!.value);

    const response = await login(created[0]!.value, 'admin').expect(204);
    const { body } = await me(cookieOf(response).split(';')[0]).expect(200);
    expect(body).toMatchObject({
      username: 'admin',
      mustChangePassword: true,
      roles: [{ code: 'SYSTEM_ADMIN', name: 'Admin Sistem' }],
    });
  });
});
