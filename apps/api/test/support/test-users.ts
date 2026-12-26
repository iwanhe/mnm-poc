import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import type { RoleCode } from '../../src/platform/auth/roles.js';
import type { ActorContext } from '../../src/platform/db/actor-context.js';

export interface SignedInUser extends ActorContext {
  cookie: string;
}

/** User beserta sesinya, dibuat langsung di database. */
export async function createSignedInUser(
  admin: Client,
  organizationId: string,
  user: { username: string; roles: RoleCode[]; buIds?: string[]; passwordHash?: string },
): Promise<SignedInUser> {
  const { username, roles, buIds = [], passwordHash = '$argon2id$x' } = user;
  const { rows } = await admin.query<{ id: string }>(
    `insert into core.app_user
       (organization_id, username, display_name, password_hash, must_change_password)
     values ($1, $2, $2, $3, false) returning id`,
    [organizationId, username, passwordHash],
  );
  const userId = rows[0]!.id;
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
