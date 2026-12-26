import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import type { AppRequest } from '../http/request-context.js';
import { ALLOWED_BEFORE_PASSWORD_CHANGE, IS_PUBLIC } from './auth.decorators.js';
import { readSessionCookie } from './session-cookie.js';
import { SessionService } from './session.service.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Dipasang global: endpoint tertutup kecuali diberi @Public(). */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AppRequest>();

    // Mencegah situs lain mengirim perubahan data memakai cookie user (CSRF).
    if (!SAFE_METHODS.has(request.method) && request.headers.origin !== this.config.webOrigin) {
      throw new ForbiddenException({
        code: 'ORIGIN_REJECTED',
        message: 'Request ditolak karena berasal dari alamat yang tidak dikenal',
      });
    }

    if (this.has(context, IS_PUBLIC)) return true;

    const token = readSessionCookie(request, this.config);
    const user = token && (await this.sessions.authenticate(token, request.correlationId));
    if (!user) {
      throw new UnauthorizedException({
        code: 'SESSION_REQUIRED',
        message: 'Sesi berakhir. Silakan login lagi.',
      });
    }

    if (user.mustChangePassword && !this.has(context, ALLOWED_BEFORE_PASSWORD_CHANGE)) {
      throw new ForbiddenException({
        code: 'PASSWORD_CHANGE_REQUIRED',
        message: 'Ganti password dulu sebelum melanjutkan',
      });
    }

    request.user = user;
    return true;
  }

  private has(context: ExecutionContext, key: string): boolean {
    return (
      this.reflector.getAllAndOverride<boolean>(key, [context.getHandler(), context.getClass()]) ??
      false
    );
  }
}
