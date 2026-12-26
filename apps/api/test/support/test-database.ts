import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { Client } from 'pg';
import { inject } from 'vitest';
import { bootstrapRoles } from '../../scripts/bootstrap-roles.ts';

const run = promisify(execFile);

export interface TestDatabase {
  admin: string;
  migration: string;
  app: string;
}

/** Database baru dengan role dan migrasi yang sama seperti produksi. */
export async function createTestDatabase(): Promise<TestDatabase> {
  const name = `test_${randomBytes(6).toString('hex')}`;
  const root = new Client({ connectionString: inject('adminDatabaseUrl') });
  await root.connect();
  await root.query(`create database ${name}`);
  await root.end();

  const urls = {
    admin: urlFor(name),
    migration: urlFor(name, 'mbms_migrator', 'migrator-test'),
    app: urlFor(name, 'mbms_app', 'app-test'),
  };
  await bootstrapRoles(urls);
  await prisma(urls, 'migrate', 'deploy');
  return urls;
}

export function prisma(urls: TestDatabase, ...args: string[]) {
  return run('pnpm', ['exec', 'prisma', ...args], {
    env: { ...process.env, MIGRATION_DATABASE_URL: urls.migration },
  });
}

function urlFor(database: string, username?: string, password?: string): string {
  const url = new URL(inject('adminDatabaseUrl'));
  url.pathname = `/${database}`;
  if (username) url.username = username;
  if (password) url.password = password;
  return url.toString();
}
