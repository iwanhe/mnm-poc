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
import { ACCESS_RULE, type AccessRule } from './auth.decorators.js';
import { permissionsOf } from './roles.js';
import { readSessionCookie } from './session-cookie.js';
import { SessionService } from './session.service.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Dipasang global: endpoint tanpa aturan akses selalu ditolak. */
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

    const rule = this.reflector.getAllAndOverride<AccessRule | undefined>(ACCESS_RULE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (rule === 'public') return true;

    const token = readSessionCookie(request, this.config);
    const user = token && (await this.sessions.authenticate(token, request.tenant));
    if (!user) {
      throw new UnauthorizedException({
        code: 'SESSION_REQUIRED',
        message: 'Sesi berakhir. Silakan login lagi.',
      });
    }

    request.user = user;
    if (rule === 'own-account') return true;

    if (user.mustChangePassword) {
      throw new ForbiddenException({
        code: 'PASSWORD_CHANGE_REQUIRED',
        message: 'Ganti password dulu sebelum melanjutkan',
      });
    }

    if (!rule || !permissionsOf(user.roles).includes(rule.permission)) {
      throw new ForbiddenException({
        code: 'PERMISSION_DENIED',
        message: 'Anda tidak punya hak untuk tindakan ini',
      });
    }
    return true;
  }
}
