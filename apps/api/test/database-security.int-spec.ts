import { Client, Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootstrapRoles } from '../scripts/bootstrap-roles.ts';
import { createTestDatabase, prisma, type TestDatabase } from './support/test-database.ts';

const SCHEMAS = [
  'core',
  'mdm',
  'inventory',
  'finance',
  'workflow',
  'audit',
  'integration',
  'procurement',
  'production',
  'sales',
  'engineering',
  'reporting',
];
const PERMISSION_DENIED = '42501';

let db: TestDatabase;
let admin: Client;
let app: Pool;
let orgA: string;
let orgB: string;

beforeAll(async () => {
  db = await createTestDatabase();
  admin = new Client({ connectionString: db.admin });
  await admin.connect();
  // Satu koneksi saja, supaya konteks yang bocor antar transaksi pasti terlihat.
  app = new Pool({ connectionString: db.app, max: 1 });

  const { rows } = await admin.query<{ id: string }>(
    `insert into core.organization (code, name) values ('A', 'Org A'), ('B', 'Org B') returning id`,
  );
  orgA = rows[0]!.id;
  orgB = rows[1]!.id;
  await admin.query(
    `insert into core.business_unit (organization_id, code, name)
     values ($1, 'PRT', 'Printing A'), ($2, 'PRT', 'Printing B')`,
    [orgA, orgB],
  );
});

afterAll(async () => {
  await app?.end();
  await admin?.end();
});

/** Menjalankan `fn` dalam transaksi role runtime dengan konteks organisasi tertentu. */
async function asApp<T>(organizationId: string | null, fn: (tx: PoolClient) => Promise<T>) {
  const tx = await app.connect();
  try {
    await tx.query('begin');
    if (organizationId !== null) {
      await tx.query(`select set_config('app.organization_id', $1, true)`, [organizationId]);
    }
    const result = await fn(tx);
    await tx.query('commit');
    return result;
  } catch (error) {
    await tx.query('rollback');
    throw error;
  } finally {
    tx.release();
  }
}

const unitNames = (tx: PoolClient) =>
  tx
    .query<{ name: string }>('select name from core.business_unit order by name')
    .then(({ rows }) => rows.map((row) => row.name));

const insertUnit = (organizationId: string, code: string) => (tx: PoolClient) =>
  tx.query(`insert into core.business_unit (organization_id, code, name) values ($1, $2, $2)`, [
    organizationId,
    code,
  ]);

describe('isolasi organisasi untuk role runtime', () => {
  it('hanya membaca data organisasinya sendiri', async () => {
    expect(await asApp(orgA, unitNames)).toEqual(['Printing A']);
    expect(await asApp(orgB, unitNames)).toEqual(['Printing B']);
    const { rows } = await asApp(orgA, (tx) => tx.query('select code from core.organization'));
    expect(rows).toEqual([{ code: 'A' }]);
  });

  it.each([null, ''])('tidak membaca apa pun dengan konteks %j', async (context) => {
    expect(await asApp(context, unitNames)).toEqual([]);
  });

  it('konteks hilang setelah transaksi selesai, di koneksi yang sama', async () => {
    await asApp(orgA, unitNames);
    expect(await asApp(null, unitNames)).toEqual([]);
  });

  it('menolak insert tanpa konteks dan ke organisasi lain', async () => {
    await expect(asApp(null, insertUnit(orgA, 'X1'))).rejects.toMatchObject({
      code: PERMISSION_DENIED,
    });
    await expect(asApp(orgA, insertUnit(orgB, 'X2'))).rejects.toMatchObject({
      code: PERMISSION_DENIED,
    });
    await expect(asApp(orgA, insertUnit(orgA, 'ENG'))).resolves.toBeDefined();
  });

  it('tidak bisa mengubah atau memindahkan baris ke organisasi lain', async () => {
    const touched = await asApp(orgA, (tx) =>
      tx.query('update core.business_unit set name = name where organization_id = $1', [orgB]),
    );
    expect(touched.rowCount).toBe(0);
    await expect(
      asApp(orgA, (tx) => tx.query('update core.business_unit set organization_id = $1', [orgB])),
    ).rejects.toMatchObject({ code: PERMISSION_DENIED });
  });

  it.each([
    'delete from core.business_unit',
    `insert into core.organization (code, name) values ('C', 'C')`,
    'alter table core.business_unit disable row level security',
    'drop policy organization_isolation on core.business_unit',
    'create table core.sneaky (id int)',
    'create table public.sneaky (id int)',
    'set role mbms_owner',
    'select * from public._prisma_migrations',
  ])('menolak: %s', async (sql) => {
    await expect(asApp(orgA, (tx) => tx.query(sql))).rejects.toMatchObject({
      code: PERMISSION_DENIED,
    });
  });
});

describe('katalog database', () => {
  const tablesWithoutRls = async () => {
    const { rows } = await admin.query<{ name: string }>(
      `select format('%I.%I', n.nspname, c.relname) as name
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = any($1) and c.relkind in ('r', 'p')
          and not (c.relrowsecurity and c.relforcerowsecurity
                   and exists (select 1 from pg_policy p where p.polrelid = c.oid))`,
      [SCHEMAS],
    );
    return rows.map((row) => row.name);
  };

  it('semua tabel memakai RLS yang dipaksakan', async () => {
    expect(await tablesWithoutRls()).toEqual([]);
  });

  it('pemeriksaan di atas menangkap tabel yang lupa diberi RLS', async () => {
    await admin.query('begin');
    try {
      await admin.query('create table inventory.forgotten (organization_id uuid)');
      expect(await tablesWithoutRls()).toEqual(['inventory.forgotten']);
    } finally {
      await admin.query('rollback');
    }
  });

  it('tidak ada schema bisnis di luar daftar yang diperiksa', async () => {
    const { rows } = await admin.query<{ name: string }>(
      `select nspname as name from pg_namespace
        where nspname !~ '^pg_' and nspname not in ('information_schema', 'public')`,
    );
    expect(rows.map((row) => row.name).sort()).toEqual([...SCHEMAS].sort());
  });

  it('semua tabel dimiliki mbms_owner, yang juga tunduk pada RLS', async () => {
    const { rows } = await admin.query(
      `select distinct tableowner from pg_tables where schemaname = any($1)`,
      [SCHEMAS],
    );
    expect(rows).toEqual([{ tableowner: 'mbms_owner' }]);

    const migrator = new Client({ connectionString: db.migration });
    await migrator.connect();
    const units = await migrator.query('select 1 from core.business_unit');
    await migrator.end();
    expect(units.rowCount).toBe(0);
  });

  it('semua view berjalan dengan hak pemanggilnya, jadi RLS tetap berlaku', async () => {
    const { rows } = await admin.query(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where c.relkind in ('v', 'm') and n.nspname = any($1)
          and not coalesce('security_invoker=true' = any(c.reloptions), false)`,
      [SCHEMAS],
    );
    expect(rows).toEqual([]);
  });

  it('schema.prisma sama dengan hasil migrasi', async () => {
    const { stdout } = await prisma(
      db,
      'migrate',
      'diff',
      '--from-config-datasource',
      '--to-schema',
      'prisma/schema',
      '--script',
    );
    expect(stdout.trim()).toBe('-- This is an empty migration.');
  });
});

describe('bootstrap role', () => {
  it('aman dijalankan ulang', async () => {
    await expect(bootstrapRoles(db)).resolves.toBeUndefined();
  });

  it('menolak bila mbms_app bisa menembus RLS', async () => {
    await admin.query('alter role mbms_app bypassrls');
    try {
      await expect(bootstrapRoles(db)).rejects.toThrow('menembus RLS');
    } finally {
      await admin.query('alter role mbms_app nobypassrls');
    }
  });

  it('menolak URL runtime yang memakai user admin', async () => {
    await expect(bootstrapRoles({ ...db, app: db.admin })).rejects.toThrow('mbms_app');
  });
});
