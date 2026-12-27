import {
  Body,
  ConflictException,
  Controller,
  Get,
  type INestApplication,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsString, MaxLength, ValidateNested } from 'class-validator';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Public } from '../src/platform/auth/auth.decorators.js';
import { loadConfig } from '../src/platform/config/app-config.js';
import type { ActorContext } from '../src/platform/db/actor-context.js';
import { DbService, type Tx } from '../src/platform/db/db.service.js';
import { IdempotencyKey } from '../src/platform/idempotency/idempotency-key.decorator.js';
import { IdempotencyService } from '../src/platform/idempotency/idempotency.service.js';
import {
  NumberingService,
  type SalesDocument,
} from '../src/platform/numbering/numbering.service.js';
import { startTestApp, WEB_ORIGIN } from './support/test-app.ts';
import { createTestDatabase } from './support/test-database.ts';

const { organizationId } = loadConfig({});
const UUID = /^[0-9a-f-]{36}$/;

let admin: Client;
let app: INestApplication<Server>;
let db: DbService;
let numbering: NumberingService;
let idempotency: IdempotencyService;
let budi: ActorContext;
let siti: ActorContext;

class LineDto {
  @IsInt()
  qty!: number;
}
class DocumentDto {
  @IsString()
  @MaxLength(5)
  name!: string;

  @ValidateNested({ each: true })
  @Type(() => LineDto)
  lines!: LineDto[];
}

/** Endpoint yang sengaja gagal dengan berbagai cara. */
@Controller('uji')
@Public()
class FailingController {
  @Get('bug')
  bug() {
    throw new Error('koneksi ke rahasia.internal gagal');
  }

  @Get('aturan')
  rule() {
    throw new ConflictException({
      code: 'STOCK_INSUFFICIENT',
      message: 'Stok tidak cukup',
      details: { available: '2.0000' },
    });
  }

  @Get('ganda')
  duplicate() {
    return db.run(budi, (tx) =>
      tx.businessUnit.create({ data: { organizationId, code: 'PRT', name: 'Dobel' } }),
    );
  }

  @Get('constraint')
  constraint() {
    return db.run(budi, (tx) =>
      tx.businessUnit.create({ data: { organizationId, code: 'huruf kecil', name: 'x' } }),
    );
  }

  @Get('sibuk')
  busy() {
    return db.run(budi, (tx) =>
      tx.$executeRawUnsafe(`do $$ begin raise exception 'x' using errcode = '40P01'; end $$`),
    );
  }

  @Get('id/:id')
  id(@Param('id', ParseUUIDPipe) id: string) {
    return id;
  }

  @Post('dokumen')
  document(@Body() body: DocumentDto) {
    return body;
  }

  @Post('key')
  key(@IdempotencyKey() key: string) {
    return { key };
  }
}

beforeAll(async () => {
  const urls = await createTestDatabase();
  admin = new Client({ connectionString: urls.admin });
  await admin.connect();
  await admin.query(`insert into core.organization (id, code, name) values ($1, 'MNM', 'Uji')`, [
    organizationId,
  ]);
  await admin.query(
    `insert into core.business_unit (organization_id, code, name) values ($1, 'PRT', 'Printing')`,
    [organizationId],
  );
  const { rows } = await admin.query<{ id: string }>(
    `insert into core.app_user (organization_id, username, display_name, password_hash)
     select $1, name, name, '$argon2id$x' from unnest(array['budi', 'siti']) name returning id`,
    [organizationId],
  );
  const actor = (userId: string): ActorContext => ({
    organizationId,
    correlationId: randomUUID(),
    userId,
    roles: [],
    buIds: [],
  });
  budi = actor(rows[0]!.id);
  siti = actor(rows[1]!.id);

  app = await startTestApp(urls.app, [FailingController]);
  db = app.get(DbService);
  numbering = app.get(NumberingService);
  idempotency = app.get(IdempotencyService);
});

afterAll(async () => {
  await app?.close();
  await admin?.end();
});

beforeEach(() => admin.query('truncate core.doc_sequence, integration.idempotency_key'));

const http = () => request(app.getHttpServer());

describe('penomoran dokumen', () => {
  const next = (type: 'PR' | 'PO', bu: string, date: string) =>
    db.run(budi, (tx) => numbering.next(tx, budi, type, bu, date));

  it('50 permintaan paralel menghasilkan nomor berurutan tanpa ganda atau bolong', async () => {
    const numbers = await Promise.all(
      Array.from({ length: 50 }, () => next('PR', 'LEM', '2026-12-26')),
    );
    expect(numbers.sort()).toEqual(
      Array.from({ length: 50 }, (_, i) => `PR-LEM-2026-${String(i + 1).padStart(4, '0')}`),
    );
  });

  it('dihitung terpisah per jenis, BU, dan tahun', async () => {
    expect(await next('PR', 'LEM', '2026-12-31')).toBe('PR-LEM-2026-0001');
    expect(await next('PR', 'PRT', '2026-12-31')).toBe('PR-PRT-2026-0001');
    expect(await next('PO', 'LEM', '2026-12-31')).toBe('PO-LEM-2026-0001');
    expect(await next('PR', 'LEM', '2027-01-01')).toBe('PR-LEM-2027-0001');
    expect(await next('PR', 'LEM', '2026-01-01')).toBe('PR-LEM-2026-0002');
  });

  it('nomor dari transaksi yang batal dipakai lagi', async () => {
    await expect(
      db.run(budi, async (tx) => {
        await numbering.next(tx, budi, 'PR', 'LEM', '2026-12-26');
        throw new Error('batal');
      }),
    ).rejects.toThrow('batal');
    expect(await next('PR', 'LEM', '2026-12-26')).toBe('PR-LEM-2026-0001');
  });

  it('nomor penjualan 12 digit dan Job 10 digit, berurutan per jenis, tipe, dan tahun', async () => {
    const next = (document: SalesDocument, type: string, date: string) =>
      db.run(budi, (tx) => numbering.nextSales(tx, budi, document, type, date));
    expect(await next('ORDER', '101', '2031-02-01')).toBe('313110100001');
    expect(await next('ORDER', '101', '2031-12-31')).toBe('313110100002');
    expect(await next('ORDER', '102', '2031-02-01')).toBe('313110200001');
    expect(await next('DELIVERY', '101', '2031-02-01')).toBe('313210100001');
    expect(await next('ORDER', '101', '2032-01-01')).toBe('323110100001');

    const job = (io: string, date: string) =>
      db.run(budi, (tx) => numbering.nextJob(tx, budi, io, date));
    expect(await job('331', '2031-02-01')).toBe('3123310001');
    expect(await job('331', '2031-02-01')).toBe('3123310002');
    expect(await job('341', '2031-02-01')).toBe('3123410001');
    expect(await job('331', '2032-02-01')).toBe('3223310001');
  });

  it('tetap unik setelah 9999', async () => {
    await admin.query(`insert into core.doc_sequence values ($1, 'LEM', 'PR', '2026', 9999)`, [
      organizationId,
    ]);
    expect(await next('PR', 'LEM', '2026-12-26')).toBe('PR-LEM-2026-10000');
  });

  it.each(['26-12-2026', '2026-12-26T00:00:00Z', ''])('menolak tanggal "%s"', async (date) => {
    await expect(next('PR', 'LEM', date)).rejects.toThrow('YYYY-MM-DD');
  });
});

describe('request ulang', () => {
  const command = (fn: (tx: Tx) => Promise<string>, options: object = {}, ctx = budi) => {
    const {
      key = 'k1',
      request = { qty: 1 },
      operation = 'uji',
    } = options as {
      key?: string;
      request?: { qty: number };
      operation?: string;
    };
    return db.run(ctx, (tx) =>
      idempotency.run(tx, ctx, { operation, key, request }, async () => ({ no: await fn(tx) })),
    );
  };
  const numbered = () =>
    vi.fn(async (tx: Tx) => {
      const no = await numbering.next(tx, budi, 'PR', 'LEM', '2026-12-26');
      await tx.$queryRaw`select pg_sleep(0.05)::text`;
      return no;
    });

  it('10 request bersamaan dengan key sama hanya diproses sekali, dengan jawaban sama', async () => {
    const fn = numbered();
    const results = await Promise.all(Array.from({ length: 10 }, () => command(fn)));
    expect(fn).toHaveBeenCalledTimes(1);
    expect(results).toEqual(Array(10).fill({ no: 'PR-LEM-2026-0001' }));
  });

  it('bila yang pertama gagal, request yang menunggu menggantikannya', async () => {
    let calls = 0;
    const fn = vi.fn(async (tx: Tx) => {
      await tx.$queryRaw`select pg_sleep(0.05)::text`;
      if (++calls === 1) throw new Error('gagal pertama');
      return 'berhasil';
    });
    const results = await Promise.allSettled([command(fn), command(fn), command(fn)]);
    expect(results.map((result) => result.status).sort()).toEqual([
      'fulfilled',
      'fulfilled',
      'rejected',
    ]);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('menolak key yang sama dengan isi berbeda', async () => {
    const fn = numbered();
    await command(fn);
    await expect(command(fn, { request: { qty: 2 } })).rejects.toMatchObject({
      response: { code: 'IDEMPOTENCY_KEY_REUSED' },
    });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('urutan field tidak dianggap perubahan isi, urutan baris dianggap', async () => {
    const fn = numbered();
    await command(fn, { request: { a: { x: 1, y: 2 }, lines: [1, 2] } });
    await command(fn, { request: { lines: [1, 2], a: { y: 2, x: 1 } } });
    expect(fn).toHaveBeenCalledTimes(1);
    await expect(command(fn, { request: { a: { x: 1, y: 2 }, lines: [2, 1] } })).rejects.toThrow();
  });

  it('key berlaku per user dan per operasi', async () => {
    const fn = numbered();
    await command(fn);
    await command(fn, { operation: 'lain' });
    await command(fn, {}, siti);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('header wajib berupa UUID', async () => {
    const send = (key?: string) => {
      const post = http().post('/api/v1/uji/key').set('Origin', WEB_ORIGIN);
      return key === undefined ? post : post.set('Idempotency-Key', key);
    };
    for (const key of [undefined, '', '1']) {
      const { body } = await send(key).expect(400);
      expect(body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    }
    const key = randomUUID();
    await send(key.toUpperCase()).expect(201, { key });
  });
});

describe('bentuk error', () => {
  const get = (path: string) => http().get(`/api/v1/uji/${path}`);

  it('meneruskan aturan bisnis beserta detailnya', async () => {
    const response = await get('aturan').expect(409);
    expect(response.body).toEqual({
      code: 'STOCK_INSUFFICIENT',
      message: 'Stok tidak cukup',
      details: { available: '2.0000' },
      correlationId: response.headers['x-correlation-id'],
    });
  });

  it.each([
    ['bug', 500, 'INTERNAL_ERROR'],
    ['constraint', 500, 'INTERNAL_ERROR'],
    ['ganda', 409, 'DUPLICATE'],
    ['sibuk', 503, 'BUSY'],
    ['id/bukan-uuid', 400, 'BAD_REQUEST'],
    ['tidak-ada', 404, 'NOT_FOUND'],
  ])('%s dijawab %i %s tanpa detail teknis', async (path, status, code) => {
    const response = await get(path).expect(status);
    expect(response.body).toEqual({
      code,
      message: expect.any(String),
      details: null,
      correlationId: expect.stringMatching(UUID),
    });
    expect(response.text).not.toMatch(
      /rahasia|prisma|constraint|business_unit|uuid is|Cannot GET/i,
    );
  });

  it('menyebutkan setiap isian yang salah, termasuk di dalam baris', async () => {
    const { body } = await http()
      .post('/api/v1/uji/dokumen')
      .set('Origin', WEB_ORIGIN)
      .send({ name: 'terlalu panjang', lines: [{ qty: 1 }, { qty: 'dua' }], sisipan: 1 })
      .expect(400);
    expect(body.code).toBe('VALIDATION_FAILED');
    expect(body.details.fields).toEqual(
      expect.arrayContaining([
        { field: 'sisipan', problem: 'tidak dikenal' },
        { field: 'name', problem: 'terlalu panjang' },
        { field: 'lines.1.qty', problem: 'harus berupa bilangan bulat' },
      ]),
    );
    expect(body.details.fields).toHaveLength(3);
  });

  it.each([
    ['JSON rusak', '{"name":', 400, 'BAD_REQUEST'],
    ['terlalu besar', JSON.stringify({ name: 'x'.repeat(600_000) }), 413, 'PAYLOAD_TOO_LARGE'],
  ])('body %s', async (_, payload, status, code) => {
    const { body } = await http()
      .post('/api/v1/uji/dokumen')
      .set('Origin', WEB_ORIGIN)
      .set('Content-Type', 'application/json')
      .send(payload)
      .expect(status);
    expect(body).toMatchObject({ code, correlationId: expect.stringMatching(UUID) });
  });
});
