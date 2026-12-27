import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  type OnModuleInit,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { ApprovalService } from '../../platform/approval/approval.service.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import {
  assertEditable,
  documentNotFound,
  DocumentsService,
  EDITABLE,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { totalOf } from '../../platform/money/amounts.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { BudgetControl, type CostControlRow } from './budget-control.service.js';
import {
  type BudgetCommand,
  type BudgetLineInput,
  type BudgetStatus,
  PROJECT_COST_TYPES,
  type ProjectBudgetDto,
  type ProjectCostType,
  type SaveBudgetDto,
} from './project-budgets.dto.js';
import { notLeaf, OPEN } from './projects.service.js';
import { compareCodes, leavesOf } from './wbs.js';

const line = {
  include: { wbs: { select: { code: true, name: true } } },
} as const satisfies Prisma.BudgetLineDefaultArgs;

const full = {
  lines: line,
  creator: { select: { displayName: true } },
  project: {
    select: {
      id: true,
      projectNo: true,
      name: true,
      status: true,
      businessUnitId: true,
      contractValue: true,
      budgets: { where: { status: 'APPROVED' }, include: { lines: line } },
    },
  },
} as const satisfies Prisma.BudgetInclude;

type Full = Prisma.BudgetGetPayload<{ include: typeof full }>;

/** Anggaran proyek berversi: Manajer Engineering, lalu Direktur (K-18). */
@Injectable()
export class ProjectBudgets implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(BudgetControl) private readonly control: BudgetControl,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
  ) {}

  onModuleInit(): void {
    const setStatus = async (tx: Tx, id: string, status: BudgetStatus) => {
      await tx.budget.update({
        where: { id, status: 'SUBMITTED' },
        data: { status, version: { increment: 1 } },
      });
    };
    this.approvals.register('BG', {
      onApproved: async (tx, _, { docId }) => {
        const { projectId } = await tx.budget.findUniqueOrThrow({ where: { id: docId } });
        await this.documents.lock(tx, 'project', projectId);
        const before = await this.control.ofProject(tx, projectId);
        await tx.budget.updateMany({
          where: { projectId, status: 'APPROVED' },
          data: { status: 'SUPERSEDED', version: { increment: 1 } },
        });
        await setStatus(tx, docId, 'APPROVED');
        await this.assertCovers(tx, projectId, before);
        await tx.project.update({
          where: { id: projectId },
          data: { status: 'ACTIVE', version: { increment: 1 } },
        });
      },
      onRejected: (tx, _, { docId }) => setStatus(tx, docId, 'REJECTED'),
      onWithdrawn: (tx, _, { docId }) => setStatus(tx, docId, 'DRAFT'),
    });
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<ProjectBudgetDto> {
    const row = await tx.budget.findFirst({
      where: { id, project: { businessUnitId: readableBusinessUnits(ctx) } },
      include: full,
    });
    if (!row) throw documentNotFound();
    const { project } = row;
    const [current] = project.budgets;
    const keyOf = ({ wbsId, costType }: { wbsId: string; costType: string }) =>
      `${wbsId}/${costType}`;
    const now = new Map(current?.lines.map((other) => [keyOf(other), other]));
    const mine = new Set(row.lines.map(keyOf));
    // Baris yang hilang di versi yang sedang disiapkan ikut ditampilkan sebagai nol.
    const removed = PREPARING.includes(row.status)
      ? [...now.values()].filter((other) => !mine.has(keyOf(other)))
      : [];
    return {
      id: row.id,
      project: { id: project.id, docNo: project.projectNo },
      projectName: project.name,
      versionNo: row.versionNo,
      status: row.status as BudgetStatus,
      reason: row.reason,
      contractValue: project.contractValue.toFixed(2),
      total: totalOf(row.lines.map(({ amount }) => amount)).toFixed(2),
      currentTotal: current ? totalOf(current.lines.map(({ amount }) => amount)).toFixed(2) : null,
      lines: [...row.lines, ...removed]
        .map((item) => ({
          wbsId: item.wbsId,
          wbsCode: item.wbs.code,
          wbsName: item.wbs.name,
          costType: item.costType as ProjectCostType,
          amount: mine.has(keyOf(item)) ? item.amount.toFixed(2) : '0.00',
          current: now.get(keyOf(item))?.amount.toFixed(2) ?? null,
        }))
        .sort(
          (a, b) =>
            compareCodes(a.wbsCode, b.wbsCode) ||
            PROJECT_COST_TYPES.indexOf(a.costType) - PROJECT_COST_TYPES.indexOf(b.costType),
        ),
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      version: row.version,
      commands: commandsFor(ctx, row),
      decidableStepId: await this.approvals.decidableStepOf(tx, ctx, id),
      approvals: await this.approvals.history(tx, 'BG', id),
    };
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    projectId: string,
    reason: string,
  ): Promise<CreatedDocumentDto> {
    await this.documents.lock(tx, 'project', projectId);
    const project = await tx.project.findUniqueOrThrow({
      where: { id: projectId },
      include: { budgets: { include: { lines: true }, orderBy: { versionNo: 'desc' } } },
    });
    assertCanActIn(ctx, project.businessUnitId);
    if (!OPEN.includes(project.status)) {
      throw wrongStatus('Proyek ini sudah ditutup atau dibatalkan');
    }
    if (project.budgets.some(({ status }) => PREPARING.includes(status))) {
      throw wrongStatus('Selesaikan dulu versi anggaran yang sedang disiapkan');
    }
    const versionNo = (project.budgets[0]?.versionNo ?? 0) + 1;
    const current = project.budgets.find(({ status }) => status === 'APPROVED');
    const { id } = await tx.budget.create({
      data: {
        organizationId: ctx.organizationId,
        projectId,
        versionNo,
        reason,
        createdBy: ctx.userId,
      },
      select: { id: true },
    });
    await this.write(
      tx,
      ctx,
      id,
      (current?.lines ?? []).map(({ wbsId, costType, amount }) => ({
        wbsId,
        costType: costType as ProjectCostType,
        amount: amount.toFixed(2),
      })),
    );
    const docNo = `${project.projectNo} v${versionNo}`;
    await this.documents.record(tx, ctx, 'project_budget', 'created', id, { docNo });
    return { id, docNo };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, reason, lines }: SaveBudgetDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertEditable(row.status);
    await assertLines(tx, row.project.id, lines);
    totalOf(lines.map(({ amount }) => new Decimal(amount)));
    await tx.budgetLine.deleteMany({ where: { budgetId: id } });
    await this.write(tx, ctx, id, lines);
    await tx.budget.update({ where: { id }, data: { reason, version: { increment: 1 } } });
    await this.documents.record(tx, ctx, 'project_budget', 'updated', id);
  }

  async submit(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    const { project } = row;
    assertEditable(row.status);
    if (!OPEN.includes(project.status)) {
      throw wrongStatus('Proyek ini sudah ditutup atau dibatalkan');
    }
    if (row.lines.length === 0) throw invalid('BUDGET_EMPTY', 'Isi anggarannya dulu');
    // WBS bisa dirinci lagi sejak draft disimpan.
    await assertLines(tx, project.id, row.lines);
    await this.approvals.submit(tx, ctx, {
      docType: 'BG',
      docId: id,
      docNo: `${project.projectNo} v${row.versionNo}`,
      title: `Anggaran ${project.name}: ${row.reason}`.slice(0, 200),
      amount: totalOf(row.lines.map(({ amount }) => amount)).toFixed(),
      businessUnitId: project.businessUnitId,
      steps: [{ role: 'ENGINEERING_MANAGER' }, { role: 'DIRECTOR' }],
    });
    await tx.budget.update({
      where: { id },
      data: { status: 'SUBMITTED', version: { increment: 1 } },
    });
  }

  withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'BG', id);
  }

  /** Anggaran tidak bisa diturunkan di bawah yang sudah terpakai atau dipesan. */
  private async assertCovers(tx: Tx, projectId: string, before: CostControlRow[]): Promise<void> {
    const old = new Map(before.map((row) => [row.wbsId + row.costType, row.budget]));
    const short = (await this.control.ofProject(tx, projectId)).find(
      ({ wbsId, costType, budget, available }) =>
        available.isNegative() && budget.lessThan(old.get(wbsId + costType) ?? 0),
    );
    if (short) {
      throw new ConflictException({
        code: 'BUDGET_BELOW_USED',
        message: `Anggaran ${short.code} ${short.name} di bawah yang sudah terpakai atau dipesan`,
      });
    }
  }

  /** Proyek dikunci lebih dulu, supaya WBS-nya tidak berubah selama anggarannya diperiksa. */
  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<Full> {
    const found = await tx.budget.findUnique({ where: { id }, select: { projectId: true } });
    if (!found) throw documentNotFound();
    await this.documents.lock(tx, 'project', found.projectId);
    await this.documents.lock(tx, 'project_budget', id, version);
    const row = await tx.budget.findUniqueOrThrow({ where: { id }, include: full });
    assertCanActIn(ctx, row.project.businessUnitId);
    return row;
  }

  private async write(
    tx: Tx,
    { organizationId }: ActorContext,
    budgetId: string,
    lines: BudgetLineInput[],
  ): Promise<void> {
    await tx.budgetLine.createMany({
      data: lines.map((item) => ({ ...item, organizationId, budgetId })),
    });
  }
}

const PREPARING: readonly string[] = [...EDITABLE, 'SUBMITTED'];

async function assertLines(
  tx: Tx,
  projectId: string,
  lines: { wbsId: string; costType: string }[],
): Promise<void> {
  const leaves = await leavesOf(tx, projectId);
  if (lines.some(({ wbsId }) => !leaves.has(wbsId))) throw notLeaf();
  if (new Set(lines.map(({ wbsId, costType }) => wbsId + costType)).size < lines.length) {
    throw invalid('LINE_DUPLICATE', 'Satu pekerjaan dan jenis biaya hanya boleh satu baris');
  }
}

function commandsFor(ctx: ActorContext, row: Full): BudgetCommand[] {
  const manages =
    permissionsOf(ctx.roles).includes('project.manage') &&
    ctx.buIds.includes(row.project.businessUnitId);
  if (!manages) return [];
  if (EDITABLE.includes(row.status)) return ['update', 'submit'];
  return row.status === 'SUBMITTED' ? ['withdraw'] : [];
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
