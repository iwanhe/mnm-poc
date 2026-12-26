import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { TenantContext } from '../db/actor-context.js';
import { DbService, type Tx } from '../db/db.service.js';
import { SESSION_IDLE_MINUTES, SESSION_MAX_HOURS } from './auth.policy.js';
import type { AuthenticatedUser } from './auth.types.js';

@Injectable()
export class SessionService {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  /** Mengembalikan token asli satu kali; database hanya menyimpan hash-nya. */
  async create(tx: Tx, ctx: TenantContext, userId: string): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await tx.$executeRaw`
      insert into core.session (organization_id, user_id, token_hash, expires_at)
      values (${ctx.organizationId}::uuid, ${userId}::uuid, ${hashToken(token)},
              now() + make_interval(hours => ${SESSION_MAX_HOURS}::int))`;
    return token;
  }

  /** User pemilik sesi yang masih berlaku, atau undefined. */
  async authenticate(token: string, ctx: TenantContext): Promise<AuthenticatedUser | undefined> {
    return this.db.run(ctx, async (tx) => {
      const [session] = await tx.$queryRaw<(AuthenticatedUser & { stale: boolean })[]>`
        select s.id as "sessionId", u.id as "userId", u.username,
               u.display_name as "displayName", u.must_change_password as "mustChangePassword",
               array(select r.role_code from core.user_role r
                      where r.organization_id = u.organization_id and r.user_id = u.id
                      order by r.role_code) as roles,
               array(select b.business_unit_id::text from core.user_bu_scope b
                      where b.organization_id = u.organization_id and b.user_id = u.id
                      order by b.business_unit_id) as "buIds",
               s.last_seen_at < now() - interval '1 minute' as stale
          from core.session s
          join core.app_user u on u.organization_id = s.organization_id and u.id = s.user_id
         where s.token_hash = ${hashToken(token)}
           and s.expires_at > now()
           and s.last_seen_at > now() - make_interval(mins => ${SESSION_IDLE_MINUTES}::int)
           and u.active`;
      if (!session) return undefined;

      const { stale, ...user } = session;
      // Dicatat paling sering sekali semenit supaya tidak menulis di setiap request.
      if (stale) {
        await tx.$executeRaw`
          update core.session set last_seen_at = now() where id = ${user.sessionId}::uuid`;
      }
      return user;
    });
  }

  async revoke(tx: Tx, sessionId: string): Promise<void> {
    await tx.session.deleteMany({ where: { id: sessionId } });
  }

  async revokeAll(tx: Tx, userId: string): Promise<void> {
    await tx.session.deleteMany({ where: { userId } });
  }

  async removeExpired(tx: Tx, userId: string): Promise<void> {
    await tx.$executeRaw`
      delete from core.session
       where user_id = ${userId}::uuid
         and (expires_at <= now()
              or last_seen_at <= now() - make_interval(mins => ${SESSION_IDLE_MINUTES}::int))`;
  }
}

function hashToken(token: string) {
  return new Uint8Array(createHash('sha256').update(token).digest());
}
