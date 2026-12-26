import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { AppRequest } from '../http/request-context.js';
import type { AuthenticatedUser } from './auth.types.js';

export const IS_PUBLIC = 'auth:public';
export const ALLOWED_BEFORE_PASSWORD_CHANGE = 'auth:before-password-change';

/** Bisa diakses tanpa login. Tanpa decorator ini, semua endpoint menolak user tanpa sesi. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Tetap bisa dipakai user yang masih wajib mengganti password. */
export const AllowedBeforePasswordChange = () => SetMetadata(ALLOWED_BEFORE_PASSWORD_CHANGE, true);

export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext): AuthenticatedUser => {
    const { user } = context.switchToHttp().getRequest<AppRequest>();
    if (!user) throw new Error('CurrentUser dipakai di endpoint tanpa sesi');
    return user;
  },
);
