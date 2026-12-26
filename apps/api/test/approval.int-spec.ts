import type { INestApplication } from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApprovalService } from '../src/platform/approval/approval.service.js';
import type { ApprovalRequest, ApproverRole } from '../src/platform/approval/approval.types.js';
import { ROLE_CODES, type RoleCode } from '../src/platform/auth/roles.js';
import { loadConfig } from '../src/platform/config/app-config.js';
import type { ActorContext } from '../src/platform/db/actor-context.js';
import { DbService } from '../src/platform/db/db.service.js';
import { startTestApp, WEB_ORIGIN } from './support/test-app.ts';
import { createTestDatabase } from './support/test-database.ts';

const { organizationId } = loadConfig({});

let admin: Client;
let runtime: Client;
let app: INestApplication<Server>;
let db: DbService;
let approvals: ApprovalService;
let bu: Record<string, string>;

const handler = {
  onApproved: vi.fn(async () => {}),
  onRejected: vi.fn(async () => {}),
  onWithdrawn: vi.fn(async () => {}),
};

interface TestUser extends ActorContext {
  cookie: string;
}

beforeAll(async () => {
  const urls = await createTestDatabase();
  admin = new Client({ connectionString: urls.admin });
  runtime = new Client({ connectionString: urls.app });
  await Promise.all([admin.connect(), runtime.connect()]);
  await admin.query(`insert into core.organization (id, code, name) values ($1, 'MNM', 'Uji')`, [
    organizationId,
  ]);
  const { rows } = await admin.query(
    `insert into core.business_unit (organization_id, code, name)
     select $1, code, code from unnest(array['PRT', 'ENG', 'LEM']) code returning code, id`,
    [organizationId],
  );
  bu = Object.fromEntries(rows.map((row) => [row.code, row.id]));
  app = await startTestApp(urls.app);
  db = app.get(DbService);
  approvals = app.get(ApprovalService);
  approvals.register('IQ', handler);
});

afterAll(async () => {
  await app?.close();
  await Promise.all([admin?.end(), runtime?.end()]);
});

let maker: TestUser;
let supervisor: TestUser;
let finance: TestUser;

beforeEach(async () => {
  vi.clearAllMocks();
  await admin.query('truncate audit.event, core.session, core.app_user cascade');
  maker = await user('maker', ['DEPT_USER']);
  supervisor = await user('supervisor', ['DEPT_SUPERVISOR']);
  finance = await user('finance', ['FINANCE']);
});

async function user(username: string, roles: RoleCode[], units = ['LEM']): Promise<TestUser> {
  const { rows } = await admin.query<{ id: string }>(
    `insert into core.app_user
       (organization_id, username, display_name, password_hash, must_change_password)
     values ($1, $2, $2, '$argon2id$x', false) returning id`,
    [organizationId, username],
  );
  const userId = rows[0]!.id;
  const buIds = units.map((code) => bu[code]!);
  await admin.query(
    `insert into core.user_role (organization_id, user_id, role_code) select $1, $2, unnest($3::text[])`,
    [organizationId, userId, roles],
  );
  await admin.query(
    `insert into core.user_bu_scope (organization_id, user_id, business_unit_id)
     select $1, $2, unnest($3::uuid[])`,
    [organizationId, userId, buIds],
  );
  const token = randomBytes(32).toString('base64url');
  await admin.query(
    `insert into core.session (organization_id, user_id, token_hash, expires_at)
     values ($1, $2, $3, now() + interval '1 hour')`,
    [organizationId, userId, createHash('sha256').update(token).digest()],
  );
  const cookie = `mbms_session=${token}`;
  return { organizationId, correlationId: randomUUID(), userId, roles, buIds, cookie };
}

const ONE_LEVEL: ApprovalRequest['steps'] = [{ role: 'DEPT_SUPERVISOR' }];
const TWO_LEVELS: ApprovalRequest['steps'] = [{ role: 'DEPT_SUPERVISOR' }, { role: 'FINANCE' }];

async function submit(
  steps: ApprovalRequest['steps'] = ONE_LEVEL,
  { by = maker, docId = randomUUID(), businessUnitId = bu.LEM! as string | null } = {},
) {
  await db.run(by, (tx) =>
    approvals.submit(tx, by, {
      docType: 'IQ',
      docId,
      docNo: 'IQ-LEM-2026-0001',
      title: 'Permintaan lem kemasan',
      businessUnitId,
      steps,
    }),
  );
  return docId;
}

const http = (as: TestUser, method: 'get' | 'post', path: string, body?: object) =>
  request(app.getHttpServer())
    [method](`/api/v1/approvals/${path}`)
    .set('Origin', WEB_ORIGIN)
    .set('Cookie', as.cookie)
    .send(body);
const inbox = async (as: TestUser) => (await http(as, 'get', 'inbox').expect(200)).body;
const pendingStep = async (): Promise<string> => {
  const { rows } = await admin.query(
    `select id from workflow.approval_step where status = 'PENDING'`,
  );
  expect(rows).toHaveLength(1);
  return rows[0].id;
};
const approve = (as: TestUser, stepId: string) => http(as, 'post', `steps/${stepId}/approve`, {});
const reject = (as: TestUser, stepId: string, reason = 'Stok masih ada') =>
  http(as, 'post', `steps/${stepId}/reject`, { reason });
const statuses = async () => {
  const { rows } = await admin.query(
    `select i.status, array_agg(s.status order by s.level) as steps
       from workflow.approval_instance i join workflow.approval_step s on s.instance_id = i.id
      group by i.id order by i.id`,
  );
  return rows;
};

describe('alur approval', () => {
  it('dua level berurutan, dokumen baru disetujui setelah level terakhir', async () => {
    const docId = await submit(TWO_LEVELS);
    expect(await inbox(finance)).toEqual([]);
    expect(await inbox(supervisor)).toMatchObject([
      {
        docNo: 'IQ-LEM-2026-0001',
        docId,
        submittedBy: 'maker',
        businessUnit: 'LEM',
        level: 1,
        totalLevels: 2,
        onBehalfOf: null,
      },
    ]);

    await approve(supervisor, await pendingStep()).expect(204);
    expect(handler.onApproved).not.toHaveBeenCalled();
    expect(await inbox(supervisor)).toEqual([]);

    await approve(finance, await pendingStep()).expect(204);
    expect(handler.onApproved).toHaveBeenCalledTimes(1);
    expect(handler.onApproved).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userId: finance.userId }),
      { docType: 'IQ', docId, docNo: 'IQ-LEM-2026-0001' },
    );
    expect(await statuses()).toEqual([{ status: 'APPROVED', steps: ['APPROVED', 'APPROVED'] }]);
  });

  it('penolakan wajib beralasan, menghentikan langkah berikutnya, dan riwayatnya tetap ada', async () => {
    const docId = await submit(TWO_LEVELS);
    const step = await pendingStep();
    await reject(supervisor, step, '   ').expect(400);
    await reject(supervisor, step).expect(204);
    expect(handler.onRejected).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ docId }),
      'Stok masih ada',
    );

    await submit(ONE_LEVEL, { docId });
    await approve(supervisor, await pendingStep()).expect(204);
    expect(await statuses()).toEqual([
      { status: 'REJECTED', steps: ['REJECTED', 'SKIPPED'] },
      { status: 'APPROVED', steps: ['APPROVED'] },
    ]);
    const history = await db.run(maker, (tx) => approvals.history(tx, 'IQ', docId));
    expect(history).toMatchObject([
      { status: 'APPROVED' },
      {
        status: 'REJECTED',
        steps: [{ note: 'Stok masih ada', actor: { displayName: 'supervisor' } }, {}],
      },
    ]);
  });

  it('keputusan batal seluruhnya bila perubahan dokumennya gagal', async () => {
    await submit();
    handler.onApproved.mockRejectedValueOnce(new Error('gagal'));
    const step = await pendingStep();
    await approve(supervisor, step).expect(500);
    expect(await statuses()).toEqual([{ status: 'PENDING', steps: ['PENDING'] }]);
    await approve(supervisor, step).expect(204);
  });

  it('dokumen yang sama tidak bisa diajukan dua kali bersamaan', async () => {
    const docId = randomUUID();
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => submit(ONE_LEVEL, { docId })),
    );
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({
      reason: { response: { code: 'ALREADY_SUBMITTED' } },
    });
  });

  it('hanya pengaju yang bisa menarik dokumennya, selama belum diputuskan', async () => {
    const docId = await submit();
    const withdraw = (by: TestUser) => db.run(by, (tx) => approvals.withdraw(tx, by, 'IQ', docId));
    await expect(withdraw(supervisor)).rejects.toMatchObject({
      response: { code: 'NOT_SUBMITTER' },
    });
    const step = await pendingStep();
    await withdraw(maker);
    expect(handler.onWithdrawn).toHaveBeenCalledTimes(1);
    const { body } = await approve(supervisor, step).expect(409);
    expect(body.code).toBe('ALREADY_DECIDED');
    await expect(withdraw(maker)).rejects.toMatchObject({ response: { code: 'ALREADY_DECIDED' } });
  });
});

describe('keputusan bersamaan', () => {
  it('10 keputusan pada satu langkah menghasilkan tepat satu pemenang', async () => {
    const others = await Promise.all(
      Array.from({ length: 9 }, (_, i) => user(`spv-${i}`, ['DEPT_SUPERVISOR'])),
    );
    await submit();
    const step = await pendingStep();
    const responses = await Promise.all(
      [supervisor, ...others].map((as, i) => (i % 2 ? reject(as, step) : approve(as, step))),
    );
    expect(responses.filter(({ status }) => status === 204)).toHaveLength(1);
    expect(responses.filter(({ status }) => status === 409)).toHaveLength(9);
    expect(handler.onApproved.mock.calls.length + handler.onRejected.mock.calls.length).toBe(1);
  });

  it('persetujuan dan penarikan bersamaan tidak pernah dua-duanya berhasil', async () => {
    for (let round = 0; round < 8; round++) {
      vi.clearAllMocks();
      const docId = await submit();
      const step = await pendingStep();
      await Promise.allSettled([
        approve(supervisor, step),
        db.run(maker, (tx) => approvals.withdraw(tx, maker, 'IQ', docId)),
      ]);
      expect(handler.onApproved.mock.calls.length + handler.onWithdrawn.mock.calls.length).toBe(1);
    }
  });
});

describe('pemisahan tugas', () => {
  const forbidden = async (as: TestUser, code = 'APPROVAL_FORBIDDEN') => {
    expect(await inbox(as)).toEqual([]);
    const { body } = await approve(as, await pendingStep()).expect(403);
    expect(body.code).toBe(code);
  };

  it('REQ-5.15: pengaju tidak bisa memutuskan dokumennya sendiri, apa pun role-nya', async () => {
    const roles = ROLE_CODES.filter((role) => role !== 'SYSTEM_ADMIN' && role !== 'AUDITOR');
    for (const role of roles as ApproverRole[]) {
      await admin.query('truncate workflow.approval_instance cascade');
      const name = role.toLowerCase().replaceAll('_', '-');
      const [first] = [await user(`a-${name}`, [role]), await user(`b-${name}`, [role])];
      await submit([{ role }], { by: first });
      await forbidden(first, 'OWN_DOCUMENT');
    }
  });

  it('Admin Sistem dan Auditor ditolak sebelum sampai ke mesin approval', async () => {
    await submit();
    const step = await pendingStep();
    for (const role of ['SYSTEM_ADMIN', 'AUDITOR'] as const) {
      const { body } = await approve(await user(role.toLowerCase(), [role], []), step).expect(403);
      expect(body.code).toBe('PERMISSION_DENIED');
    }
  });

  it('role lain dan BU lain tidak bisa memutuskan', async () => {
    await submit();
    await forbidden(finance);
    await forbidden(await user('spv-prt', ['DEPT_SUPERVISOR'], ['PRT']));
    await forbidden(await user('spv-tanpa-bu', ['DEPT_SUPERVISOR'], []));
  });

  it('Direktur hanya memutuskan di BU yang ditugaskan', async () => {
    const [lem, all, none] = [
      await user('dir-lem', ['DIRECTOR'], ['LEM']),
      await user('dir-prt', ['DIRECTOR'], ['PRT']),
      await user('dir-tanpa-bu', ['DIRECTOR'], []),
    ];
    await submit([{ role: 'DIRECTOR' }]);
    await forbidden(all);
    await forbidden(none);
    await approve(lem, await pendingStep()).expect(204);
  });

  it('dokumen tanpa BU bisa diputuskan pemegang role dari BU mana pun', async () => {
    const other = await user('spv-prt', ['DEPT_SUPERVISOR'], ['PRT']);
    await submit(ONE_LEVEL, { businessUnitId: null });
    await approve(other, await pendingStep()).expect(204);
  });

  it('level 2 harus orang yang berbeda dari level 1', async () => {
    const both = await user('rangkap', ['DEPT_SUPERVISOR', 'FINANCE']);
    await submit(TWO_LEVELS);
    await approve(both, await pendingStep()).expect(204);
    await forbidden(both);
    await approve(finance, await pendingStep()).expect(204);
  });

  it('pengajuan ditolak sejak awal bila approver tidak mungkin cukup', async () => {
    await admin.query('update core.app_user set active = false where id = $1', [finance.userId]);
    const noApprover = { response: { code: 'NO_APPROVER' } };
    await expect(submit(TWO_LEVELS)).rejects.toMatchObject(noApprover);
    await expect(submit(ONE_LEVEL, { by: supervisor })).rejects.toMatchObject(noApprover);
    await expect(submit(ONE_LEVEL, { businessUnitId: bu.PRT! })).rejects.toMatchObject(noApprover);
    expect(await statuses()).toEqual([]);
  });

  it('keputusan yang sudah diambil tidak bisa diubah role runtime', async () => {
    await submit();
    await approve(supervisor, await pendingStep()).expect(204);
    await runtime.query(`select set_config('app.organization_id', $1, false)`, [organizationId]);
    for (const table of ['approval_step', 'approval_instance']) {
      await expect(
        runtime.query(`update workflow.${table} set status = 'REJECTED'`),
      ).rejects.toThrow('APPROVAL_IMMUTABLE');
      await expect(runtime.query(`delete from workflow.${table}`)).rejects.toThrow('denied');
    }
  });
});

describe('pengganti approver', () => {
  let substitute: TestUser;
  const day = async (offset: number): Promise<string> => {
    const { rows } = await admin.query(
      `select ((now() at time zone 'Asia/Jakarta')::date + $1::int)::text as day`,
      [offset],
    );
    return rows[0].day;
  };
  const delegate = async (from: number, to: number, as = supervisor, to_ = substitute) =>
    http(as, 'post', 'delegations', {
      delegateId: to_.userId,
      startsOn: await day(from),
      endsOn: await day(to),
    });
  const assigned = (): ApprovalRequest['steps'] => [
    { role: 'DEPT_SUPERVISOR', assigneeId: supervisor.userId },
  ];

  beforeEach(async () => {
    substitute = await user('pengganti', ['DEPT_SUPERVISOR']);
  });

  it('langkah untuk orang tertentu hanya terbuka bagi orang itu dan penggantinya', async () => {
    await submit(assigned());
    const step = await pendingStep();
    expect(await inbox(substitute)).toEqual([]);
    await approve(substitute, step).expect(403);

    expect((await delegate(0, 3)).status).toBe(204);
    expect(await inbox(supervisor)).toHaveLength(1);
    expect(await inbox(substitute)).toMatchObject([{ onBehalfOf: 'supervisor' }]);
    await approve(substitute, step).expect(204);
    const { rows } = await admin.query('select acted_by, on_behalf_of from workflow.approval_step');
    expect(rows).toEqual([{ acted_by: substitute.userId, on_behalf_of: supervisor.userId }]);
  });

  it.each([
    ['belum mulai', `starts_on = starts_on + 1, ends_on = ends_on + 5`],
    ['sudah lewat', `starts_on = starts_on - 5, ends_on = starts_on - 1`],
    ['dibatalkan', `revoked_at = now()`],
  ])('tidak berlaku bila %s', async (_, change) => {
    await submit(assigned());
    expect((await delegate(0, 0)).status).toBe(204);
    expect(await inbox(substitute)).toHaveLength(1);
    await admin.query(`update workflow.approval_delegation set ${change}`);
    expect(await inbox(substitute)).toEqual([]);
    await approve(substitute, await pendingStep()).expect(403);
  });

  it('pengganti yang kehilangan role atau BU tidak bisa memutuskan lagi', async () => {
    await submit(assigned());
    expect((await delegate(0, 3)).status).toBe(204);
    await admin.query('delete from core.user_bu_scope where user_id = $1', [substitute.userId]);
    await approve(substitute, await pendingStep()).expect(403);
  });

  it('tidak bisa dipakai untuk memutuskan dua level atau dokumen sendiri', async () => {
    expect((await delegate(0, 3)).status).toBe(204);
    // Dokumen milik pengganti sendiri.
    await submit(assigned(), { by: substitute });
    await approve(substitute, await pendingStep()).expect(403);
    await admin.query('truncate workflow.approval_instance cascade');

    // Orang yang diwakili sudah memutuskan level 1.
    await admin.query(
      `insert into core.user_role (organization_id, user_id, role_code)
       select $1, unnest($2::uuid[]), 'FINANCE'`,
      [organizationId, [supervisor.userId, substitute.userId]],
    );
    await submit([{ role: 'DEPT_SUPERVISOR', assigneeId: supervisor.userId }, { role: 'FINANCE' }]);
    await approve(substitute, await pendingStep()).expect(204);
    await approve(substitute, await pendingStep()).expect(403);
    await approve(supervisor, await pendingStep()).expect(403);
    await approve(finance, await pendingStep()).expect(204);
  });

  it('langkah yang menunjuk pengaju sendiri dibuka untuk pemegang role yang lain', async () => {
    await submit(assigned(), { by: supervisor });
    await approve(supervisor, await pendingStep()).expect(403);
    await approve(substitute, await pendingStep()).expect(204);
  });

  it('pengganti harus punya semua role dan BU yang sama', async () => {
    const busy = await user('rangkap', ['DEPT_SUPERVISOR', 'FINANCE'], ['LEM', 'PRT']);
    const { body } = await http(supervisor, 'get', 'delegations/candidates').expect(200);
    expect(body.map((candidate: { displayName: string }) => candidate.displayName)).toEqual([
      'pengganti',
      'rangkap',
    ]);
    expect((await http(busy, 'get', 'delegations/candidates')).body).toEqual([]);
    for (const invalid of [finance, supervisor, maker]) {
      const response = await delegate(0, 1, supervisor, invalid);
      expect(response.body.code).toBe('DELEGATE_INVALID');
    }
  });

  it('menolak rentang yang tidak sah atau bertumpuk, juga bila dikirim bersamaan', async () => {
    expect((await delegate(-1, 1)).body.code).toBe('PERIOD_INVALID');
    expect((await delegate(3, 2)).body.code).toBe('PERIOD_INVALID');
    // Tanggal dihitung dulu supaya semua permintaan benar-benar berangkat bersamaan.
    const period = { startsOn: await day(1), endsOn: await day(3) };
    for (let round = 0; round < 5; round++) {
      await admin.query('truncate workflow.approval_delegation');
      const responses = await Promise.all(
        Array.from({ length: 6 }, () =>
          http(supervisor, 'post', 'delegations', { delegateId: substitute.userId, ...period }),
        ),
      );
      expect(responses.filter(({ status }) => status === 204)).toHaveLength(1);
      expect(responses.filter(({ status }) => status === 409)).toHaveLength(5);
    }
    expect((await delegate(3, 5)).body.code).toBe('DELEGATION_OVERLAP');
    expect((await delegate(10, 12)).status).toBe(204);
    await http(supervisor, 'post', 'delegations', {
      delegateId: substitute.userId,
      startsOn: '2027-02-30',
      endsOn: '2027-03-01',
    }).expect(400);
  });

  it('hanya pemberi yang bisa membatalkan, dan semuanya tercatat', async () => {
    expect((await delegate(0, 3)).status).toBe(204);
    const { body } = await http(substitute, 'get', 'delegations').expect(200);
    expect(body).toMatchObject([
      { delegator: 'supervisor', delegate: 'pengganti', givenByMe: false, startsOn: await day(0) },
    ]);
    await http(substitute, 'post', `delegations/${body[0].id}/revoke`).expect(404);
    await http(supervisor, 'post', `delegations/${body[0].id}/revoke`).expect(204);
    await http(supervisor, 'post', `delegations/${body[0].id}/revoke`).expect(404);
    const { rows } = await admin.query('select action, actor_user_id from audit.event order by id');
    expect(rows).toEqual([
      { action: 'approval.delegation_created', actor_user_id: supervisor.userId },
      { action: 'approval.delegation_revoked', actor_user_id: supervisor.userId },
    ]);
  });
});
