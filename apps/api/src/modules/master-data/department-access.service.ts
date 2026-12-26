import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';

/** Hubungan user dengan departemen: siapa yang boleh mengajukan, dan siapa supervisornya. */
@Injectable()
export class DepartmentAccess {
  /** Departemen milik user ini. BU-nya null bila departemennya dipakai bersama. */
  async requireMember(tx: Tx, ctx: ActorContext, departmentId: string) {
    const department = await tx.department.findFirst({
      where: { id: departmentId, active: true, users: { some: { userId: ctx.userId } } },
      select: { id: true, name: true, businessUnitId: true },
    });
    if (!department) {
      throw new ForbiddenException({
        code: 'DEPARTMENT_FORBIDDEN',
        message: 'Anda tidak terdaftar di departemen ini, atau departemennya nonaktif',
      });
    }
    return department;
  }

  /** Approver pertama permintaan barang, peminjaman tools, dan PR. */
  async supervisorOf(tx: Tx, departmentId: string): Promise<string> {
    const supervisor = await tx.userDepartment.findFirst({
      where: {
        departmentId,
        user: { active: true, roles: { some: { roleCode: 'DEPT_SUPERVISOR' } } },
      },
      select: { userId: true },
    });
    if (!supervisor) {
      throw new ConflictException({
        code: 'NO_SUPERVISOR',
        message: 'Departemen ini belum punya supervisor. Hubungi Admin Sistem.',
      });
    }
    return supervisor.userId;
  }
}
