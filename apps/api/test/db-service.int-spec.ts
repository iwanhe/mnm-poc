import { Test, type TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { APP_CONFIG } from '../src/platform/config/app-config.js';
import { ConfigModule } from '../src/platform/config/config.module.js';
import type { ActorContext } from '../src/platform/db/actor-context.js';
import { DatabaseModule } from '../src/platform/db/database.module.js';
import { DbService, type Tx } from '../src/platform/db/db.service.js';
import { createTestDatabase } from './support/test-database.ts';

let module: TestingModule;
let db: DbService;
let actorA: ActorContext;
let actorB: ActorContext;

const actor = (organizationId: string): ActorContext => ({
  organizationId,
  userId: randomUUID(),
  roles: [],
  buIds: [],
  correlationId: 'test',
});

beforeAll(async () => {
  const urls = await createTestDatabase();
  const admin = new Client({ connectionString: urls.admin });
  await admin.connect();
  const { rows } = await admin.query<{ id: string }>(
    `insert into core.organization (code, name) values ('A', 'Org A'), ('B', 'Org B') returning id`,
  );
  await admin.query(
    `insert into core.business_unit (organization_id, code, name)
     select id, unit, 'Org ' || code from core.organization, unnest(array['PRT', 'ENG']) unit`,
  );
  // Meniru constraint yang baru diperiksa saat commit, seperti keseimbangan jurnal nanti.
  await admin.query(`
    create function core.fail_at_commit() returns trigger language plpgsql as
      $$ begin raise exception 'gagal saat commit' using errcode = new.name; end $$;
    create constraint trigger fail_at_commit after update on core.business_unit
      deferrable initially deferred for each row
      when (new.code = 'ENG' and new.name in ('40001', '23514'))
      execute function core.fail_at_commit();`);
  await admin.end();
  actorA = actor(rows[0]!.id);
  actorB = actor(rows[1]!.id);

  module = await Test.createTestingModule({ imports: [ConfigModule, DatabaseModule] })
    .overrideProvider(APP_CONFIG)
    .useValue({ port: 0, databaseUrl: urls.app })
    .setLogger({ log() {}, warn() {}, error() {} })
    .compile();
  await module.init();
  db = module.get(DbService);
});

afterAll(() => module?.close());

const rename = (tx: Tx, code: string, name: string) =>
  tx.businessUnit.updateMany({ where: { code }, data: { name } });

const nameOf = (code: string) =>
  db.run(actorA, async (tx) => (await tx.businessUnit.findFirstOrThrow({ where: { code } })).name);

describe('DbService.run', () => {
  it('200 transaksi paralel dari dua organisasi tidak saling melihat data', async () => {
    const seen = await Promise.all(
      Array.from({ length: 200 }, (_, i) => {
        const ctx = i % 2 ? actorA : actorB;
        return db.run(ctx, async (tx) => {
          const before = await tx.businessUnit.findMany();
          await tx.$queryRaw`select pg_sleep(random() * 0.01)::text`;
          const after = await tx.businessUnit.findMany();
          return [...before, ...after].map((unit) => unit.organizationId === ctx.organizationId);
        });
      }),
    );
    expect(seen).toHaveLength(200);
    expect(seen.every((rows) => rows.length === 4 && rows.every(Boolean))).toBe(true);
  });

  it('tidak meninggalkan konteks di koneksi pool', async () => {
    const prisma = module.get(PrismaClient, { strict: false });
    await Promise.all(
      Array.from({ length: 20 }, () => db.run(actorA, (tx) => tx.$queryRaw`select 1`)),
    );
    const leftovers = await Promise.all(
      Array.from({ length: 20 }, () => prisma.businessUnit.count()),
    );
    expect(leftovers.every((count) => count === 0)).toBe(true);
  });

  it('membatalkan semua perubahan bila fn gagal, tanpa mengulang', async () => {
    const before = await nameOf('PRT');
    const fn = vi.fn(async (tx: Tx) => {
      await rename(tx, 'PRT', 'Harus batal');
      throw new Error('aturan bisnis');
    });
    await expect(db.run(actorA, fn)).rejects.toThrow('aturan bisnis');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(await nameOf('PRT')).toBe(before);
  });

  it.each(['', 'bukan-uuid', undefined])('menolak organisasi %j sebelum query', async (id) => {
    const fn = vi.fn();
    await expect(db.run(actor(id as string), fn)).rejects.toThrow('Konteks organisasi');
    expect(fn).not.toHaveBeenCalled();
  });

  it('menolak run di dalam run', async () => {
    await expect(db.run(actorA, () => db.run(actorA, async () => undefined))).rejects.toThrow(
      'tidak boleh bersarang',
    );
  });

  it.each([
    ['query Prisma', rename],
    [
      'raw SQL',
      (tx: Tx, code: string, name: string) =>
        tx.$executeRaw`update core.business_unit set name = ${name} where code = ${code}`,
    ],
  ])('mengulang transaksi yang kena deadlock (%s)', async (_, update) => {
    let attempts = 0;
    let arrived = 0;
    let release: () => void;
    const bothLocked = new Promise<void>((resolve) => (release = resolve));

    const crossUpdate = (first: string, second: string, name: string) =>
      db.run(actorA, async (tx) => {
        attempts++;
        await update(tx, first, name);
        if (++arrived === 2) release();
        await bothLocked;
        await update(tx, second, name);
      });

    await Promise.all([crossUpdate('PRT', 'ENG', 'satu'), crossUpdate('ENG', 'PRT', 'dua')]);
    expect(attempts).toBe(3);
    expect(await nameOf('PRT')).toBe(await nameOf('ENG'));
  });

  it.each(['40P01', '40001'])('menyerah setelah 3 percobaan untuk %s', async (code) => {
    const fn = vi.fn((tx: Tx) => raise(tx, code));
    await expect(db.run(actorA, fn)).rejects.toThrow();
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it.each(['23505', '42501', 'P0001'])('tidak mengulang error %s', async (code) => {
    const fn = vi.fn((tx: Tx) => raise(tx, code));
    await expect(db.run(actorA, fn)).rejects.toThrow();
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('error saat commit', () => {
  it.each([
    ['40001', 3],
    ['23514', 1],
  ])('%s dijalankan %i kali dan tidak menyimpan apa pun', async (sqlState, calls) => {
    const before = await nameOf('ENG');
    const fn = vi.fn((tx: Tx) => rename(tx, 'ENG', sqlState));
    await expect(db.run(actorA, fn)).rejects.toThrow();
    expect(fn).toHaveBeenCalledTimes(calls);
    expect(await nameOf('ENG')).toBe(before);
  });
});

const raise = (tx: Tx, code: string) =>
  tx.$executeRawUnsafe(`do $$ begin raise exception 'uji' using errcode = '${code}'; end $$`);
