import { Client } from 'pg';

const OWNER = 'mbms_owner';
const MIGRATOR = 'mbms_migrator';
const APP = 'mbms_app';

export interface BootstrapUrls {
  admin: string;
  migration: string;
  app: string;
  shadow?: string | undefined;
}

/**
 * Membuat role dan hak dasar. Aman dijalankan berulang.
 * Role berlaku untuk seluruh cluster PostgreSQL, jadi tidak bisa ditaruh di migrasi Prisma.
 */
export async function bootstrapRoles(urls: BootstrapUrls): Promise<void> {
  const migratorPassword = passwordFor(urls.migration, MIGRATOR);
  const appPassword = passwordFor(urls.app, APP);

  await withClient(urls.admin, async (client) => {
    await client.query('begin');
    // Mencegah dua bootstrap bersamaan membuat role yang sama.
    await client.query(`select pg_advisory_xact_lock(hashtext('mbms-bootstrap'))`);
    await createRole(client, OWNER, 'nologin');
    await createRole(client, MIGRATOR, 'login', migratorPassword);
    await createRole(client, APP, 'login', appPassword);
    await client.query(`grant ${OWNER} to ${MIGRATOR}`);
    // Semua objek yang dibuat migrasi menjadi milik mbms_owner, bukan mbms_migrator.
    await client.query(`alter role ${MIGRATOR} set role to ${OWNER}`);
    await assertAppRoleIsRestricted(client);
    await grantDatabase(client);
    await client.query('commit');
  });

  if (urls.shadow) await createShadowDatabase(urls.admin, urls.shadow);
}

async function createRole(
  client: Client,
  role: string,
  login: 'login' | 'nologin',
  password?: string,
): Promise<void> {
  const { rowCount } = await client.query('select 1 from pg_roles where rolname = $1', [role]);
  if (!rowCount) await client.query(`create role ${role}`);
  await client.query(
    `alter role ${role} ${login}` + (password ? ` password ${client.escapeLiteral(password)}` : ''),
  );
}

async function assertAppRoleIsRestricted(client: Client): Promise<void> {
  const { rows } = await client.query<{ unsafe: boolean }>(
    `select rolsuper or rolbypassrls or rolcreaterole or rolcreatedb
              or exists (select 1 from pg_auth_members m where m.member = r.oid) as unsafe
       from pg_roles r where rolname = $1`,
    [APP],
  );
  if (rows[0]?.unsafe !== false) {
    throw new Error(
      `${APP} punya hak yang bisa menembus RLS (superuser, bypassrls, createrole, createdb, ` +
        'atau anggota role lain). Cabut hak itu, lalu ulangi.',
    );
  }
}

async function grantDatabase(client: Client): Promise<void> {
  const { rows } = await client.query<{ name: string }>('select current_database() as name');
  const database = client.escapeIdentifier(rows[0]!.name);
  await client.query(`revoke all on database ${database} from public`);
  await client.query(`grant connect on database ${database} to ${MIGRATOR}, ${APP}`);
  await client.query(`grant create on database ${database} to ${OWNER}`);
  // Schema public hanya menyimpan tabel riwayat migrasi Prisma.
  await client.query(`grant usage, create on schema public to ${OWNER}`);
}

async function createShadowDatabase(adminUrl: string, shadowUrl: string): Promise<void> {
  const name = new URL(shadowUrl).pathname.slice(1);
  await withClient(adminUrl, async (client) => {
    const { rowCount } = await client.query('select 1 from pg_database where datname = $1', [name]);
    if (!rowCount) {
      await client.query(`create database ${client.escapeIdentifier(name)} owner ${OWNER}`);
    }
  });
}

function passwordFor(url: string, expectedUser: string): string {
  const { username, password } = new URL(url);
  if (decodeURIComponent(username) !== expectedUser || !password) {
    throw new Error(`URL database harus memakai user ${expectedUser} beserta password-nya`);
  }
  return decodeURIComponent(password);
}

async function withClient(url: string, run: (client: Client) => Promise<void>): Promise<void> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await run(client);
  } finally {
    await client.end();
  }
}
