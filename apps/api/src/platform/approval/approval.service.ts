import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Inject,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { effectiveRoles, type RoleCode, ROLES } from '../auth/roles.js';
import type { ActorContext } from '../db/actor-context.js';
import type { Tx } from '../db/db.service.js';
import { empty, sql, TODAY } from '../db/sql.js';
import type { DocType } from '../numbering/numbering.service.js';
import type { ApprovalHistoryDto, ApprovalHistoryStepDto } from './approvals.dto.js';
import type { ApprovalHandler, ApprovalRequest, ApprovedDocument } from './approval.types.js';

export interface InboxItem {
  stepId: string;
  docType: string;
  docId: string;
  docNo: string;
  title: string;
  amount: string | null;
  businessUnit: string | null;
  submittedBy: string;
  submittedAt: Date;
  level: number;
  totalLevels: number;
  /** Nama orang yang diwakili, bila user memutuskan sebagai pengganti. */
  onBehalfOf: string | null;
}

interface DecidableStep extends InboxItem {
  instanceId: string;
  onBehalfOfId: string | null;
}

@Injectable()
export class ApprovalService {
  private readonly handlers = new Map<DocType, ApprovalHandler>();

  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  /** Dipanggil sekali per jenis dokumen, di `onModuleInit` modul pemiliknya. */
  register(docType: DocType, handler: ApprovalHandler): void {
    if (this.handlers.has(docType)) throw new Error(`Handler approval ${docType} sudah terdaftar`);
    this.handlers.set(docType, handler);
  }

  async submit(tx: Tx, ctx: ActorContext, request: ApprovalRequest): Promise<void> {
    this.handlerFor(request.docType);
    // Pengaju tidak bisa menyetujui dokumennya sendiri, jadi langkah itu dibuka untuk
    // pemegang role yang lain.
    const steps = request.steps.map(({ role, assigneeId }) => ({
      role,
      assigneeId: assigneeId === ctx.userId ? null : (assigneeId ?? null),
    }));
    await this.assertCanBeCompleted(tx, ctx, request.businessUnitId, steps);

    const [instance] = await tx.approvalInstance.createManyAndReturn({
      data: {
        organizationId: ctx.organizationId,
        docType: request.docType,
        docId: request.docId,
        docNo: request.docNo,
        title: request.title,
        amount: request.amount ?? null,
        businessUnitId: request.businessUnitId,
        submittedBy: ctx.userId,
      },
      select: { id: true },
      skipDuplicates: true,
    });
    if (!instance) {
      throw new ConflictException({
        code: 'ALREADY_SUBMITTED',
        message: `${request.docNo} sudah diajukan dan masih menunggu approval`,
      });
    }
    await tx.approvalStep.createMany({
      data: steps.map(({ role, assigneeId }, index) => ({
        organizationId: ctx.organizationId,
        instanceId: instance.id,
        level: index + 1,
        roleCode: role,
        assigneeId,
        status: index === 0 ? 'PENDING' : 'WAITING',
      })),
    });
    await this.record(tx, ctx, 'approval.submitted', instance.id, request.docNo);
  }

  /** Langkah yang bisa diputuskan user ini sekarang, yang paling lama menunggu lebih dulu. */
  async inbox(tx: Tx, ctx: ActorContext): Promise<InboxItem[]> {
    const steps = await this.decidableSteps(tx, ctx);
    return steps.map(({ instanceId, onBehalfOfId, ...item }) => item);
  }

  /** Langkah dokumen ini yang bisa diputuskan user sekarang, untuk tombol di halaman dokumen. */
  async decidableStepOf(tx: Tx, ctx: ActorContext, docId: string): Promise<string | null> {
    const step = (await this.decidableSteps(tx, ctx)).find((item) => item.docId === docId);
    return step?.stepId ?? null;
  }

  async approve(tx: Tx, ctx: ActorContext, stepId: string, note?: string): Promise<void> {
    const step = await this.decide(tx, ctx, stepId, 'APPROVED', note);
    const { count: opened } = await tx.approvalStep.updateMany({
      where: { instanceId: step.instanceId, level: step.level + 1, status: 'WAITING' },
      data: { status: 'PENDING' },
    });
    if (opened > 0) return;

    const document = await this.complete(tx, step.instanceId, 'APPROVED');
    await this.handlerFor(document.docType).onApproved(tx, ctx, document);
  }

  async reject(tx: Tx, ctx: ActorContext, stepId: string, reason: string): Promise<void> {
    const step = await this.decide(tx, ctx, stepId, 'REJECTED', reason);
    const document = await this.complete(tx, step.instanceId, 'REJECTED');
    await this.handlerFor(document.docType).onRejected(tx, ctx, document, reason);
  }

  /** Pengaju menarik dokumennya selama belum selesai diputuskan. */
  async withdraw(tx: Tx, ctx: ActorContext, docType: DocType, docId: string): Promise<void> {
    const [instance] = await tx.$queryRaw<{ id: string; docNo: string; submittedBy: string }[]>`
      select id, doc_no as "docNo", submitted_by as "submittedBy" from workflow.approval_instance
       where doc_type = ${docType} and doc_id = ${docId}::uuid and status = 'PENDING'
         for update`;
    if (!instance) throw alreadyDecided();
    if (instance.submittedBy !== ctx.userId) {
      throw new ForbiddenException({
        code: 'NOT_SUBMITTER',
        message: 'Hanya pengaju yang bisa menarik dokumen ini',
      });
    }
    const document = await this.complete(tx, instance.id, 'WITHDRAWN');
    await this.record(tx, ctx, 'approval.withdrawn', instance.id, instance.docNo);
    await this.handlerFor(docType).onWithdrawn(tx, ctx, document);
  }

  /**
   * Semua pengajuan dokumen ini beserta keputusannya, yang terbaru lebih dulu.
   * Modul dokumen wajib memeriksa dulu bahwa user boleh membaca dokumennya.
   */
  async history(tx: Tx, docType: DocType, docId: string): Promise<ApprovalHistoryDto[]> {
    const name = { select: { displayName: true } } as const;
    const instances = await tx.approvalInstance.findMany({
      where: { docType, docId },
      orderBy: { id: 'desc' },
      select: {
        id: true,
        status: true,
        submittedAt: true,
        submitter: name,
        steps: {
          orderBy: { level: 'asc' },
          select: {
            level: true,
            roleCode: true,
            status: true,
            actedAt: true,
            note: true,
            assignee: name,
            actor: name,
            represented: name,
          },
        },
      },
    });
    // Isi status dan role dijamin check constraint.
    return instances.map(({ submitter, steps, status, ...instance }) => ({
      id: instance.id,
      status: status as ApprovalHistoryDto['status'],
      submittedBy: submitter.displayName,
      submittedAt: instance.submittedAt,
      steps: steps.map((step) => ({
        level: step.level,
        roleCode: step.roleCode as RoleCode,
        roleName: ROLES[step.roleCode as RoleCode].name,
        status: step.status as ApprovalHistoryStepDto['status'],
        assignee: step.assignee?.displayName ?? null,
        actedBy: step.actor?.displayName ?? null,
        onBehalfOf: step.represented?.displayName ?? null,
        actedAt: step.actedAt,
        note: step.note,
      })),
    }));
  }

  private async decide(
    tx: Tx,
    ctx: ActorContext,
    stepId: string,
    status: 'APPROVED' | 'REJECTED',
    note?: string,
  ): Promise<DecidableStep> {
    // Mengunci pengajuannya membuat keputusan dan penarikan yang bersamaan berjalan bergantian.
    const [current] = await tx.$queryRaw<{ submittedBy: string }[]>`
      select i.submitted_by as "submittedBy"
        from workflow.approval_instance i
        join workflow.approval_step s on s.organization_id = i.organization_id and s.instance_id = i.id
       where s.id = ${stepId}::uuid
         for update of i`;
    if (!current) {
      throw new NotFoundException({ code: 'STEP_NOT_FOUND', message: 'Approval tidak ditemukan' });
    }
    if (current.submittedBy === ctx.userId) {
      throw new ForbiddenException({
        code: 'OWN_DOCUMENT',
        message: 'Anda tidak bisa memutuskan dokumen yang Anda ajukan sendiri',
      });
    }

    const [step] = await this.decidableSteps(tx, ctx, stepId);
    if (!step) {
      // Status dibaca lagi setelah kunci didapat.
      const latest = await tx.approvalStep.findUniqueOrThrow({ where: { id: stepId } });
      if (latest.status !== 'PENDING') throw alreadyDecided();
      throw new ForbiddenException({
        code: 'APPROVAL_FORBIDDEN',
        message: 'Anda tidak berhak memutuskan langkah approval ini',
      });
    }

    const { count } = await tx.approvalStep.updateMany({
      where: { id: stepId, status: 'PENDING' },
      data: {
        status,
        actedBy: ctx.userId,
        onBehalfOf: step.onBehalfOfId,
        actedAt: new Date(),
        note: note?.trim() || null,
      },
    });
    if (count === 0) throw alreadyDecided();

    await this.record(
      tx,
      ctx,
      status === 'APPROVED' ? 'approval.approved' : 'approval.rejected',
      step.instanceId,
      step.docNo,
      { level: step.level, ...(step.onBehalfOfId && { onBehalfOf: step.onBehalfOfId }) },
    );
    return step;
  }

  /**
   * Satu-satunya aturan tentang siapa yang boleh memutuskan, dipakai daftar dan keputusan:
   * - punya role langkah itu, di BU dokumennya;
   * - bila langkah menunjuk orang tertentu: orang itu atau penggantinya hari ini;
   * - bukan pengaju, dan tidak mewakili pengaju;
   * - belum memutuskan langkah lain di pengajuan yang sama, untuk diri sendiri atau diwakili.
   */
  private decidableSteps(tx: Tx, ctx: ActorContext, stepId?: string): Promise<DecidableStep[]> {
    const me = sql`${ctx.userId}::uuid`;
    return tx.$queryRaw<DecidableStep[]>`
      select s.id as "stepId", s.instance_id as "instanceId", i.doc_type as "docType",
             i.doc_id as "docId", i.doc_no as "docNo", i.title, i.amount::text as amount,
             bu.name as "businessUnit", submitter.display_name as "submittedBy",
             i.submitted_at as "submittedAt", s.level,
             (select count(*)::int from workflow.approval_step t
               where t.organization_id = s.organization_id and t.instance_id = s.instance_id
             ) as "totalLevels",
             case when s.assignee_id <> ${me} then assignee.display_name end as "onBehalfOf",
             case when s.assignee_id <> ${me} then s.assignee_id end as "onBehalfOfId"
        from workflow.approval_step s
        join workflow.approval_instance i
          on i.organization_id = s.organization_id and i.id = s.instance_id
        join core.app_user submitter
          on submitter.organization_id = i.organization_id and submitter.id = i.submitted_by
        left join core.app_user assignee
          on assignee.organization_id = s.organization_id and assignee.id = s.assignee_id
        left join core.business_unit bu
          on bu.organization_id = i.organization_id and bu.id = i.business_unit_id
       where s.status = 'PENDING'
         ${stepId ? sql`and s.id = ${stepId}::uuid` : empty}
         and s.role_code = any(${effectiveRoles(ctx.roles)}::text[])
         and (i.business_unit_id is null or i.business_unit_id = any(${[...ctx.buIds]}::uuid[]))
         and i.submitted_by <> ${me}
         and s.assignee_id is distinct from i.submitted_by
         and (s.assignee_id is null or s.assignee_id = ${me} or exists (
               select 1 from workflow.approval_delegation d
                where d.organization_id = s.organization_id
                  and d.delegator_id = s.assignee_id and d.delegate_id = ${me}
                  and d.revoked_at is null and ${TODAY} between d.starts_on and d.ends_on))
         and not exists (
               select 1 from workflow.approval_step p
                where p.organization_id = s.organization_id and p.instance_id = s.instance_id
                  and p.status = 'APPROVED'
                  and (p.acted_by in (${me}, coalesce(s.assignee_id, ${me}))
                       or p.on_behalf_of in (${me}, coalesce(s.assignee_id, ${me}))))
       order by i.submitted_at, s.id`;
  }

  private async complete(
    tx: Tx,
    instanceId: string,
    status: 'APPROVED' | 'REJECTED' | 'WITHDRAWN',
  ): Promise<ApprovedDocument> {
    await tx.approvalStep.updateMany({
      where: { instanceId, status: { in: ['WAITING', 'PENDING'] } },
      data: { status: 'SKIPPED' },
    });
    const { docType, docId, docNo } = await tx.approvalInstance.update({
      where: { id: instanceId },
      data: { status, completedAt: new Date() },
    });
    return { docType: docType as DocType, docId, docNo };
  }

  /** Menolak pengajuan yang sejak awal tidak mungkin selesai karena approver-nya kurang. */
  private async assertCanBeCompleted(
    tx: Tx,
    ctx: ActorContext,
    businessUnitId: string | null,
    steps: { role: string; assigneeId: string | null }[],
  ): Promise<void> {
    const candidates: string[][] = [];
    for (const { role, assigneeId } of steps) {
      const users = await tx.appUser.findMany({
        where: {
          active: true,
          id: { not: ctx.userId, ...(assigneeId && { equals: assigneeId }) },
          roles: { some: { roleCode: role } },
          ...(businessUnitId && { buScopes: { some: { businessUnitId } } }),
        },
        select: { id: true },
      });
      candidates.push(users.map((user) => user.id));
    }
    if (!hasDistinctApprovers(candidates)) {
      throw new ConflictException({
        code: 'NO_APPROVER',
        message:
          'Belum ada approver yang cukup untuk dokumen ini. Hubungi Admin Sistem untuk ' +
          'melengkapi role dan Business Unit approver.',
      });
    }
  }

  private handlerFor(docType: DocType): ApprovalHandler {
    const handler = this.handlers.get(docType);
    if (!handler) throw new Error(`Handler approval ${docType} belum didaftarkan`);
    return handler;
  }

  private record(
    tx: Tx,
    ctx: ActorContext,
    action: string,
    instanceId: string,
    docNo: string,
    details: Prisma.InputJsonObject = {},
  ): Promise<void> {
    return this.audit.record(tx, ctx, {
      action,
      actorUserId: ctx.userId,
      entityType: 'approval_instance',
      entityId: instanceId,
      details: { docNo, ...details },
    });
  }
}

/** Apakah setiap langkah bisa diisi orang yang berbeda. */
export function hasDistinctApprovers(
  [candidates, ...rest]: string[][],
  used: readonly string[] = [],
): boolean {
  if (!candidates) return true;
  return candidates.some((id) => !used.includes(id) && hasDistinctApprovers(rest, [...used, id]));
}

function alreadyDecided(): ConflictException {
  return new ConflictException({
    code: 'ALREADY_DECIDED',
    message: 'Dokumen ini sudah diputuskan atau ditarik. Muat ulang untuk melihat hasilnya.',
  });
}
