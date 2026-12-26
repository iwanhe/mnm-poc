import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { hashPassword, temporaryPassword } from '../../platform/auth/password.js';
import { accessProblem, ROLE_CODES, type RoleCode, ROLES } from '../../platform/auth/roles.js';
import { SessionService } from '../../platform/auth/session.service.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService, type Tx } from '../../platform/db/db.service.js';
import type { PageQuery } from '../../platform/http/fields.js';
import type {
  CreateUserDto,
  UpdateUserDto,
  UserDto,
  UserFormOptionsDto,
  UserPageDto,
} from './users.dto.js';

const businessUnitFields = { id: true, code: true, name: true } as const;

const userFields = {
  id: true,
  username: true,
  displayName: true,
  active: true,
  version: true,
  roles: { select: { roleCode: true } },
  buScopes: {
    select: { businessUnit: { select: businessUnitFields } },
    orderBy: { businessUnit: { code: 'asc' } },
  },
  departments: {
    select: { department: { select: businessUnitFields } },
    orderBy: { department: { code: 'asc' } },
  },
} satisfies Prisma.AppUserSelect;

type UserRow = Prisma.AppUserGetPayload<{ select: typeof userFields }>;

@Injectable()
export class UsersService {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  list(ctx: ActorContext, { search, page, pageSize }: PageQuery): Promise<UserPageDto> {
    const where: Prisma.AppUserWhereInput = search
      ? {
          OR: [
            { username: { contains: search, mode: 'insensitive' } },
            { displayName: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {};
    return this.db.run(ctx, async (tx) => {
      const rows = await tx.appUser.findMany({
        where,
        select: userFields,
        orderBy: { username: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return { items: rows.map(toDto), total: await tx.appUser.count({ where }) };
    });
  }

  formOptions(ctx: ActorContext): Promise<UserFormOptionsDto> {
    return this.db.run(ctx, async (tx) => ({
      roles: ROLE_CODES.map((code) => {
        const { name, buAccess, exclusive = false } = ROLES[code];
        return { code, name, buAccess, exclusive };
      }),
      businessUnits: await tx.businessUnit.findMany({
        where: { active: true },
        select: businessUnitFields,
        orderBy: { code: 'asc' },
      }),
      departments: await tx.department.findMany({
        where: { active: true },
        select: { ...businessUnitFields, businessUnitId: true },
        orderBy: { code: 'asc' },
      }),
    }));
  }

  async create(ctx: ActorContext, input: CreateUserDto): Promise<string> {
    assertValidAccess(input.roles, input.businessUnitIds);
    const password = temporaryPassword();
    const passwordHash = await hashPassword(password);

    await this.db.run(ctx, async (tx) => {
      await lockUsers(tx);
      const [user] = await tx.appUser.createManyAndReturn({
        data: {
          organizationId: ctx.organizationId,
          username: input.username,
          displayName: input.displayName,
          passwordHash,
        },
        select: { id: true },
        skipDuplicates: true,
      });
      if (!user) {
        throw new ConflictException({
          code: 'USERNAME_TAKEN',
          message: `Username ${input.username} sudah dipakai`,
        });
      }
      await this.replaceAccess(tx, ctx, user.id, input);
      await this.record(tx, ctx, 'user.created', user.id, {
        username: input.username,
        roles: input.roles,
        businessUnitIds: input.businessUnitIds,
        departmentIds: input.departmentIds,
      });
    });
    return password;
  }

  async update(ctx: ActorContext, id: string, input: UpdateUserDto): Promise<void> {
    assertNotSelf(ctx, id);
    assertValidAccess(input.roles, input.businessUnitIds);

    await this.db.run(ctx, async (tx) => {
      const before = await this.lockForChange(tx, id, input.version);
      await tx.appUser.update({
        where: { id },
        data: { displayName: input.displayName, version: { increment: 1 } },
      });
      await this.replaceAccess(tx, ctx, id, input);
      await this.assertAdminRemains(tx);
      await this.record(tx, ctx, 'user.updated', id, {
        before: {
          displayName: before.displayName,
          roles: before.roles.map((role) => role.roleCode),
          businessUnitIds: before.buScopes.map((scope) => scope.businessUnit.id),
          departmentIds: before.departments.map((row) => row.department.id),
        },
        after: {
          displayName: input.displayName,
          roles: input.roles,
          businessUnitIds: input.businessUnitIds,
          departmentIds: input.departmentIds,
        },
      });
    });
  }

  async setActive(ctx: ActorContext, id: string, version: number, active: boolean): Promise<void> {
    assertNotSelf(ctx, id);
    await this.db.run(ctx, async (tx) => {
      const user = await this.lockForChange(tx, id, version);
      if (active) {
        await this.assertDepartments(tx, id, {
          roles: user.roles.map((role) => role.roleCode as RoleCode),
          businessUnitIds: user.buScopes.map((scope) => scope.businessUnit.id),
          departmentIds: user.departments.map((row) => row.department.id),
        });
      }
      await tx.appUser.update({ where: { id }, data: { active, version: { increment: 1 } } });
      if (!active) await this.sessions.revokeAll(tx, id);
      await this.assertAdminRemains(tx);
      await this.record(tx, ctx, active ? 'user.activated' : 'user.deactivated', id);
    });
  }

  async resetPassword(ctx: ActorContext, id: string, version: number): Promise<string> {
    assertNotSelf(ctx, id);
    const password = temporaryPassword();
    const passwordHash = await hashPassword(password);
    await this.db.run(ctx, async (tx) => {
      await this.lockForChange(tx, id, version);
      await tx.appUser.update({
        where: { id },
        data: {
          passwordHash,
          mustChangePassword: true,
          failedLoginCount: 0,
          lockedUntil: null,
          version: { increment: 1 },
        },
      });
      await this.sessions.revokeAll(tx, id);
      await this.record(tx, ctx, 'user.password_reset', id);
    });
    return password;
  }

  private async lockForChange(tx: Tx, id: string, version: number): Promise<UserRow> {
    await lockUsers(tx);
    const user = await tx.appUser.findUnique({ where: { id }, select: userFields });
    if (!user) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User tidak ditemukan' });
    }
    if (user.version !== version) {
      throw new ConflictException({
        code: 'VERSION_CONFLICT',
        message: 'Data user sudah diubah orang lain. Muat ulang, lalu coba lagi.',
      });
    }
    return user;
  }

  private async replaceAccess(
    tx: Tx,
    ctx: ActorContext,
    userId: string,
    { roles, businessUnitIds, departmentIds }: CreateUserDto | UpdateUserDto,
  ): Promise<void> {
    const known = await tx.businessUnit.count({ where: { id: { in: businessUnitIds } } });
    if (known !== businessUnitIds.length) {
      throw new BadRequestException({
        code: 'BUSINESS_UNIT_UNKNOWN',
        message: 'Business Unit tidak dikenal',
      });
    }
    const { organizationId } = ctx;
    await tx.userRole.deleteMany({ where: { userId } });
    await tx.userBuScope.deleteMany({ where: { userId } });
    await tx.userRole.createMany({
      data: roles.map((roleCode) => ({ organizationId, userId, roleCode })),
    });
    await tx.userBuScope.createMany({
      data: businessUnitIds.map((businessUnitId) => ({ organizationId, userId, businessUnitId })),
    });
    await this.assertDepartments(tx, userId, { roles, businessUnitIds, departmentIds });
    await tx.userDepartment.deleteMany({ where: { userId } });
    await tx.userDepartment.createMany({
      data: departmentIds.map((departmentId) => ({ organizationId, userId, departmentId })),
    });
  }

  private async assertDepartments(
    tx: Tx,
    userId: string,
    {
      roles,
      businessUnitIds,
      departmentIds,
    }: Pick<CreateUserDto, 'roles' | 'businessUnitIds' | 'departmentIds'>,
  ): Promise<void> {
    const departments = await tx.department.findMany({ where: { id: { in: departmentIds } } });
    const outside = departments.find(
      ({ businessUnitId }) => businessUnitId && !businessUnitIds.includes(businessUnitId),
    );
    if (departments.length !== departmentIds.length || outside) {
      throw new BadRequestException({
        code: 'DEPARTMENT_INVALID',
        message: outside
          ? `Departemen ${outside.name} ada di Business Unit yang tidak ditugaskan ke user ini`
          : 'Departemen tidak dikenal',
      });
    }
    if (!roles.includes('DEPT_SUPERVISOR')) return;
    // Approval ditujukan ke satu orang, supaya ia bisa menunjuk pengganti.
    const taken = await tx.userDepartment.findFirst({
      where: {
        departmentId: { in: departmentIds },
        userId: { not: userId },
        user: { active: true, roles: { some: { roleCode: 'DEPT_SUPERVISOR' } } },
      },
      select: {
        department: { select: { name: true } },
        user: { select: { displayName: true } },
      },
    });
    if (taken) {
      throw new ConflictException({
        code: 'SUPERVISOR_EXISTS',
        message: `Supervisor ${taken.department.name} sudah ada: ${taken.user.displayName}`,
      });
    }
  }

  private async assertAdminRemains(tx: Tx): Promise<void> {
    const admins = await tx.appUser.count({
      where: { active: true, roles: { some: { roleCode: 'SYSTEM_ADMIN' } } },
    });
    if (admins === 0) {
      throw new ConflictException({
        code: 'LAST_ADMIN',
        message: 'Harus ada minimal satu Admin Sistem yang aktif',
      });
    }
  }

  private record(
    tx: Tx,
    ctx: ActorContext,
    action: string,
    entityId: string,
    details?: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(tx, ctx, {
      action,
      actorUserId: ctx.userId,
      entityType: 'app_user',
      entityId,
      ...(details && { details }),
    });
  }
}

/** Perubahan akses berjalan bergantian, supaya aturan antar user selalu tepat. */
async function lockUsers(tx: Tx): Promise<void> {
  await tx.$executeRaw`select pg_advisory_xact_lock(hashtext('mbms-users'))`;
}

function assertValidAccess(roles: RoleCode[], businessUnitIds: string[]): void {
  const message = accessProblem(roles, businessUnitIds);
  if (message) throw new BadRequestException({ code: 'ACCESS_INVALID', message });
}

function assertNotSelf(ctx: ActorContext, id: string): void {
  if (ctx.userId === id) {
    throw new ForbiddenException({
      code: 'OWN_ACCOUNT',
      message: 'Akun sendiri hanya bisa diubah oleh Admin Sistem lain',
    });
  }
}

function toDto({ roles, buScopes, departments, ...user }: UserRow): UserDto {
  const codes = roles.map((role) => role.roleCode);
  return {
    ...user,
    roles: ROLE_CODES.filter((code) => codes.includes(code)).map((code) => ({
      code,
      name: ROLES[code].name,
    })),
    businessUnits: buScopes.map((scope) => scope.businessUnit),
    departments: departments.map((row) => row.department),
  };
}
