import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { ActorContext } from '../db/actor-context.js';
import type { AppRequest } from '../http/request-context.js';
import type { AuthenticatedUser } from './auth.types.js';
import type { Permission } from './roles.js';

/*
 * Setiap endpoint wajib memakai salah satu dari tiga decorator ini.
 * Endpoint tanpa decorator selalu ditolak.
 */
export const ACCESS_RULE = 'auth:access-rule';
export type AccessRule = 'public' | 'own-account' | { permission: Permission };

/** Bisa diakses tanpa login. */
export const Public = () => SetMetadata(ACCESS_RULE, 'public' satisfies AccessRule);

/** Urusan akun sendiri: cukup login, walau belum punya role atau masih wajib ganti password. */
export const OwnAccount = () => SetMetadata(ACCESS_RULE, 'own-account' satisfies AccessRule);

/** Hanya untuk role yang punya hak ini di `roles.ts`. */
export const RequirePermission = (permission: Permission) =>
  SetMetadata(ACCESS_RULE, { permission } satisfies AccessRule);

export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext): AuthenticatedUser => userOf(context),
);

/** Konteks untuk `DbService.run`, audit, dan pemeriksaan BU. */
export const Actor = createParamDecorator((_: unknown, context: ExecutionContext): ActorContext => {
  const { userId, roles, buIds } = userOf(context);
  const { tenant } = context.switchToHttp().getRequest<AppRequest>();
  return { ...tenant, userId, roles, buIds };
});

function userOf(context: ExecutionContext): AuthenticatedUser {
  const { user } = context.switchToHttp().getRequest<AppRequest>();
  if (!user) throw new Error('Endpoint ini tidak memeriksa sesi');
  return user;
}
