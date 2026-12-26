import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  type OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import type { TenantContext } from '../db/actor-context.js';
import { DbService, type Tx } from '../db/db.service.js';
import {
  IP_WINDOW_MINUTES,
  LOCK_MINUTES,
  MAX_FAILED_LOGINS,
  MAX_FAILED_LOGINS_PER_IP,
} from './auth.policy.js';
import type { AuthenticatedUser } from './auth.types.js';
import { hashPassword, passwordProblem, verifyPassword } from './password.js';
import { SessionService } from './session.service.js';

export interface RequestOrigin {
  ip: string | undefined;
  correlationId: string;
}

interface Attempt {
  id: string;
  passwordHash: string;
}

const LOGIN_FAILED = 'auth.login.failed';
const LOCK_RULE = `Akun dikunci ${LOCK_MINUTES} menit setelah ${MAX_FAILED_LOGINS} kali gagal.`;

@Injectable()
export class AuthService implements OnModuleInit {
  private decoyHash!: string;

  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    this.decoyHash = await hashPassword('dipakai saat username tidak dikenal');
  }

  async login(username: string, password: string, origin: RequestOrigin): Promise<string> {
    const ctx = this.context(origin);
    const name = username.trim().toLowerCase();

    const attempt = await this.db.run(ctx, async (tx) => {
      await this.rejectBusyIp(tx, origin.ip);
      return this.reserveAttempt(tx, { username: name });
    });

    // Hash tetap dihitung untuk user yang tidak ada atau terkunci, supaya lama
    // prosesnya tidak membocorkan username mana yang terdaftar.
    const matches = await verifyPassword(password, attempt?.passwordHash ?? this.decoyHash);
    if (!attempt || !matches) {
      await this.db.run(ctx, (tx) => this.recordFailure(tx, ctx, name, attempt, origin.ip));
      throw invalidCredentials();
    }

    return this.db.run(ctx, async (tx) => {
      // Syarat hash dan active menolak login yang bersamaan dengan ganti password atau penonaktifan.
      const { count } = await tx.appUser.updateMany({
        where: { id: attempt.id, passwordHash: attempt.passwordHash, active: true },
        data: { failedLoginCount: 0, lockedUntil: null },
      });
      if (count === 0) throw invalidCredentials();

      await this.sessions.removeExpired(tx, attempt.id);
      const token = await this.sessions.create(tx, ctx, attempt.id);
      await this.audit.record(tx, ctx, {
        action: 'auth.login.succeeded',
        actorUserId: attempt.id,
        ip: origin.ip,
      });
      return token;
    });
  }

  async logout(user: AuthenticatedUser, origin: RequestOrigin): Promise<void> {
    const ctx = this.context(origin);
    await this.db.run(ctx, async (tx) => {
      await this.sessions.revoke(tx, user.sessionId);
      await this.audit.record(tx, ctx, {
        action: 'auth.logout',
        actorUserId: user.userId,
        ip: origin.ip,
      });
    });
  }

  /** Mengakhiri semua sesi user, lalu mengembalikan token sesi baru. */
  async changePassword(
    user: AuthenticatedUser,
    currentPassword: string,
    newPassword: string,
    origin: RequestOrigin,
  ): Promise<string> {
    const problem =
      currentPassword === newPassword
        ? 'Password baru harus berbeda dari password sekarang'
        : passwordProblem(newPassword, user.username);
    if (problem) throw new BadRequestException({ code: 'PASSWORD_REJECTED', message: problem });

    const ctx = this.context(origin);
    // Memakai batas percobaan yang sama dengan login, supaya sesi curian tidak bisa
    // dipakai menebak password tanpa batas.
    const attempt = await this.db.run(ctx, (tx) => this.reserveAttempt(tx, { id: user.userId }));
    const matches = await verifyPassword(currentPassword, attempt?.passwordHash ?? this.decoyHash);
    if (!attempt || !matches) {
      await this.db.run(ctx, (tx) =>
        this.audit.record(tx, ctx, {
          action: 'auth.password.change_failed',
          actorUserId: user.userId,
          ip: origin.ip,
        }),
      );
      throw new BadRequestException({
        code: 'CURRENT_PASSWORD_INVALID',
        message: `Password sekarang salah. ${LOCK_RULE}`,
      });
    }

    const passwordHash = await hashPassword(newPassword);
    return this.db.run(ctx, async (tx) => {
      const { count } = await tx.appUser.updateMany({
        where: { id: user.userId, passwordHash: attempt.passwordHash, active: true },
        data: {
          passwordHash,
          mustChangePassword: false,
          failedLoginCount: 0,
          lockedUntil: null,
          version: { increment: 1 },
        },
      });
      if (count === 0) throw invalidCredentials();

      await this.sessions.revokeAll(tx, user.userId);
      const token = await this.sessions.create(tx, ctx, user.userId);
      await this.audit.record(tx, ctx, {
        action: 'auth.password.changed',
        actorUserId: user.userId,
        ip: origin.ip,
      });
      return token;
    });
  }

  private context(origin: RequestOrigin): TenantContext {
    return { organizationId: this.config.organizationId, correlationId: origin.correlationId };
  }

  /**
   * Mencatat percobaan sebelum password diperiksa. Dengan begitu, tebakan yang dikirim
   * bersamaan tetap terhitung satu per satu dan tidak bisa melewati batas.
   * Undefined berarti user tidak ada, tidak aktif, atau sedang terkunci.
   */
  private async reserveAttempt(
    tx: Tx,
    by: { username: string } | { id: string },
  ): Promise<Attempt | undefined> {
    const user = await tx.appUser.findFirst({ where: by, select: { id: true } });
    if (!user) return undefined;
    const [attempt] = await tx.$queryRaw<Attempt[]>`
      update core.app_user
         set failed_login_count = case when locked_until is null then failed_login_count + 1 else 1 end,
             locked_until = case
               when locked_until is null and failed_login_count + 1 >= ${MAX_FAILED_LOGINS}::int
               then now() + make_interval(mins => ${LOCK_MINUTES}::int)
             end
       where id = ${user.id}::uuid and active and (locked_until is null or locked_until <= now())
      returning id, password_hash as "passwordHash"`;
    return attempt;
  }

  private async rejectBusyIp(tx: Tx, ip: string | undefined): Promise<void> {
    if (!ip) return;
    const [row] = await tx.$queryRaw<{ failures: number }[]>`
      select count(*)::int as failures from audit.event
       where action = ${LOGIN_FAILED} and ip = ${ip}::inet
         and occurred_at > now() - make_interval(mins => ${IP_WINDOW_MINUTES}::int)`;
    if (row!.failures >= MAX_FAILED_LOGINS_PER_IP) {
      throw new HttpException(
        {
          code: 'TOO_MANY_ATTEMPTS',
          message: `Terlalu banyak percobaan login. Coba lagi dalam ${IP_WINDOW_MINUTES} menit.`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async recordFailure(
    tx: Tx,
    ctx: TenantContext,
    username: string,
    attempt: Attempt | undefined,
    ip: string | undefined,
  ): Promise<void> {
    const user = await tx.appUser.findFirst({ where: { username }, select: { id: true } });
    await this.audit.record(tx, ctx, {
      action: LOGIN_FAILED,
      entityType: 'app_user',
      entityId: user?.id,
      // Username yang tidak dikenal tidak dicatat: bisa jadi itu password yang salah ketik kolom.
      details: { reason: attempt ? 'password' : user ? 'locked_or_inactive' : 'unknown_user' },
      ip,
    });
  }
}

/** Satu pesan untuk semua sebab, supaya tidak membocorkan username yang terdaftar. */
function invalidCredentials(): UnauthorizedException {
  return new UnauthorizedException({
    code: 'INVALID_CREDENTIALS',
    message: `Username atau password salah. ${LOCK_RULE}`,
  });
}
