import { randomBytes, randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { hashPassword } from '../src/platform/auth/password.ts';

export interface FirstAdmin {
  organizationId: string;
  organizationCode: string;
  organizationName: string;
  username: string;
  displayName: string;
}

/**
 * Membuat organisasi (bila belum ada) dan user pertama.
 * Mengembalikan password sementara yang wajib diganti saat login pertama.
 */
export async function createFirstAdmin(migrationUrl: string, admin: FirstAdmin): Promise<string> {
  const password = randomBytes(12).toString('base64url');
  const passwordHash = await hashPassword(password);

  const client = new Client({ connectionString: migrationUrl });
  await client.connect();
  try {
    await client.query('begin');
    await client.query(`select pg_advisory_xact_lock(hashtext('mbms-create-admin'))`);
    await client.query(`select set_config('app.organization_id', $1, true)`, [
      admin.organizationId,
    ]);
    await client.query(
      `insert into core.organization (id, code, name) values ($1, $2, $3)
       on conflict (id) do nothing`,
      [admin.organizationId, admin.organizationCode, admin.organizationName],
    );

    const existing = await client.query('select 1 from core.app_user limit 1');
    if (existing.rowCount) {
      throw new Error('Sudah ada user. Perintah ini hanya untuk membuat admin pertama.');
    }

    const { rows } = await client.query<{ id: string }>(
      `insert into core.app_user (organization_id, username, display_name, password_hash)
       values ($1, $2, $3, $4) returning id`,
      [admin.organizationId, admin.username, admin.displayName, passwordHash],
    );
    await client.query(
      `insert into audit.event (organization_id, action, entity_type, entity_id, correlation_id)
       values ($1, 'user.first_admin_created', 'app_user', $2, $3)`,
      [admin.organizationId, rows[0]!.id, randomUUID()],
    );
    await client.query('commit');
  } finally {
    await client.end();
  }
  return password;
}
