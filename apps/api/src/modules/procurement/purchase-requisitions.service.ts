import { BadRequestException, Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { ApprovalService } from '../../platform/approval/approval.service.js';
import { assertCanActIn } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import {
  assertEditable,
  DocumentsService,
  EDITABLE,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { BudgetControl } from '../engineering/budget-control.service.js';
import { toWbsLink, wbsLink } from '../engineering/wbs-link.dto.js';
import {
  assertReadable,
  assertRequester,
  assertSameUnit,
  readableGoods,
  requireStockItems,
  requireWarehouse,
} from '../inventory/goods-access.js';
import { reference, stockItem, toStockItem } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { DepartmentAccess } from '../master-data/department-access.service.js';
import { lineAmount, needsDirector, totalOf } from '../../platform/money/amounts.js';
import type {
  CreateRequisitionDto,
  ListRequisitionsQuery,
  RequisitionCommand,
  RequisitionDetailDto,
  RequisitionPageDto,
  RequisitionRowDto,
  RequisitionStatus,
} from './purchase-requisitions.dto.js';

const summary = {
  id: true,
  prNo: true,
  status: true,
  purpose: true,
  needDate: true,
  requestedBy: true,
  createdAt: true,
  version: true,
  department: reference,
  warehouse: { select: { ...reference.select, businessUnitId: true } },
  requester: { select: { displayName: true } },
  lines: { select: { qty: true, estPrice: true } },
} as const satisfies Prisma.PurchaseRequisitionSelect;

const full = {
  ...summary,
  job: { select: { id: true, jobNo: true } },
  wbs: wbsLink,
  lines: {
    select: {
      id: true,
      item: stockItem,
      qty: true,
      estPrice: true,
      qtyOrdered: true,
      notes: true,
    },
    orderBy: { lineNo: 'asc' },
  },
} as const satisfies Prisma.PurchaseRequisitionSelect;

type Row = Prisma.PurchaseRequisitionGetPayload<{ select: typeof summary }>;
type Full = Prisma.PurchaseRequisitionGetPayload<{ select: typeof full }>;

/** Permintaan pembelian untuk stok, satu Job, atau satu pekerjaan proyek. */
@Injectable()
export class PurchaseRequisitionsService implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(BudgetControl) private readonly budgets: BudgetControl,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(DepartmentAccess) private readonly departments: DepartmentAccess,
  ) {}

  onModuleInit(): void {
    const setStatus = async (tx: Tx, id: string, status: RequisitionStatus) => {
      await tx.purchaseRequisition.update({
        where: { id, status: 'SUBMITTED' },
        data: { status, version: { increment: 1 } },
      });
    };
    this.approvals.register('PR', {
      onApproved: (tx, _, { docId }) => setStatus(tx, docId, 'APPROVED'),
      onRejected: (tx, _, { docId }) => setStatus(tx, docId, 'REJECTED'),
      onWithdrawn: (tx, _, { docId }) => setStatus(tx, docId, 'DRAFT'),
    });
  }

  async list(tx: Tx, ctx: ActorContext, query: ListRequisitionsQuery): Promise<RequisitionPageDto> {
    const { search, status, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.PurchaseRequisitionWhereInput = {
      AND: [
        readable(ctx),
        search
          ? {
              OR: [
                { prNo: contains },
                { purpose: contains },
                { lines: { some: { item: { OR: [{ code: contains }, { name: contains }] } } } },
              ],
            }
          : {},
      ],
      ...(status && { status }),
    };
    const rows = await tx.purchaseRequisition.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.purchaseRequisition.count({ where }) };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<RequisitionDetailDto> {
    const decidableStepId = await this.approvals.decidableStepOf(tx, ctx, id);
    const visible = await tx.purchaseRequisition.count({ where: { AND: [{ id }, readable(ctx)] } });
    assertReadable(visible > 0, decidableStepId);
    const row = await tx.purchaseRequisition.findUniqueOrThrow({ where: { id }, select: full });
    const [commitment] = await tx.$queryRaw<{ open: string }[]>`
      select coalesce(sum(open_amount), 0)::text as open
        from procurement.commitment where source_type = 'PR' and source_id = ${id}::uuid`;
    return {
      ...toRow(row),
      job: row.job && { id: row.job.id, docNo: row.job.jobNo },
      wbs: row.wbs && toWbsLink(row.wbs),
      lines: row.lines.map((line) => ({
        ...line,
        item: toStockItem(line.item),
        qty: line.qty.toFixed(),
        estPrice: line.estPrice.toFixed(),
        amount: lineAmount(line.qty, line.estPrice).toFixed(),
        qtyOrdered: line.qtyOrdered.toFixed(),
      })),
      openCommitment: commitment!.open,
      commands: commandsFor(ctx, row),
      decidableStepId,
      approvals: await this.approvals.history(tx, 'PR', id),
    };
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    { lines, ...input }: CreateRequisitionDto,
  ): Promise<CreatedDocumentDto> {
    const { businessUnitId, data } = await this.resolve(tx, ctx, input, lines);
    const prNo = await this.documents.nextNumber(tx, ctx, 'PR', businessUnitId);
    const { organizationId } = ctx;
    const { id } = await tx.purchaseRequisition.create({
      data: { ...data, prNo, organizationId, requestedBy: ctx.userId },
      select: { id: true },
    });
    await this.writeLines(tx, ctx, id, lines);
    await this.documents.record(tx, ctx, 'purchase_requisition', 'created', id, { prNo });
    return { id, docNo: prNo };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    { lines, ...input }: CreateRequisitionDto,
  ): Promise<void> {
    const requisition = await this.lock(tx, id, version);
    assertRequester(ctx, requisition.requestedBy);
    assertEditable(requisition.status);
    const { businessUnitId, data } = await this.resolve(tx, ctx, input, lines);
    assertSameUnit(requisition.warehouse.businessUnitId, businessUnitId);
    await tx.purchaseRequisition.update({
      where: { id },
      data: { ...data, version: { increment: 1 } },
    });
    await tx.purchaseRequisitionLine.deleteMany({ where: { requisitionId: id } });
    await this.writeLines(tx, ctx, id, lines);
    await this.documents.record(tx, ctx, 'purchase_requisition', 'updated', id);
  }

  /** Sejak diajukan, nilainya tercatat sebagai commitment (view `procurement.commitment`). */
  async submit(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const requisition = await this.lock(tx, id, version);
    const { department, warehouse } = requisition;
    assertRequester(ctx, requisition.requestedBy);
    assertEditable(requisition.status);
    await this.departments.requireMember(tx, ctx, department.id);
    const total = amountOf(requisition);
    await this.approvals.submit(tx, ctx, {
      docType: 'PR',
      docId: id,
      docNo: requisition.prNo,
      title: `PR ${department.name}: ${requisition.purpose}`.slice(0, 200),
      amount: total.toFixed(),
      businessUnitId: warehouse.businessUnitId,
      steps: [
        {
          role: 'DEPT_SUPERVISOR',
          assigneeId: await this.departments.supervisorOf(tx, department.id),
        },
        ...(needsDirector(total) ? [{ role: 'DIRECTOR' } as const] : []),
      ],
    });
    await this.budgets.guard(tx, [requisition.wbs?.id], () => this.setStatus(tx, id, 'SUBMITTED'));
  }

  withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'PR', id);
  }

  /** Sisa yang belum masuk PO tidak jadi dibeli, dan commitment-nya lepas. */
  async close(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const requisition = await this.lock(tx, id, version);
    if (buys(ctx)) assertCanActIn(ctx, requisition.warehouse.businessUnitId);
    else assertRequester(ctx, requisition.requestedBy);
    if (requisition.status !== 'APPROVED') {
      throw wrongStatus('Hanya PR yang disetujui dan masih punya sisa yang bisa ditutup');
    }
    await this.setStatus(tx, id, 'CLOSED');
    await this.documents.record(tx, ctx, 'purchase_requisition', 'closed', id);
  }

  private async lock(tx: Tx, id: string, version: number): Promise<Full> {
    await this.documents.lock(tx, 'purchase_requisition', id, version);
    return tx.purchaseRequisition.findUniqueOrThrow({ where: { id }, select: full });
  }

  private async setStatus(tx: Tx, id: string, status: RequisitionStatus): Promise<void> {
    await tx.purchaseRequisition.update({
      where: { id },
      data: { status, version: { increment: 1 } },
    });
  }

  private async resolve(
    tx: Tx,
    ctx: ActorContext,
    input: Omit<CreateRequisitionDto, 'lines'>,
    lines: CreateRequisitionDto['lines'],
  ) {
    const department = await this.departments.requireMember(tx, ctx, input.departmentId);
    const warehouse = await requireWarehouse(tx, ctx, department, input.warehouseId);
    const { jobId, wbsId } = input;
    if (jobId && wbsId) {
      throw new BadRequestException({
        code: 'TARGET_AMBIGUOUS',
        message: 'Satu PR hanya untuk satu Job atau satu pekerjaan proyek',
      });
    }
    // Jasa hanya untuk Job atau proyek, karena biayanya butuh tujuan selain stok.
    await requireStockItems(tx, lines, Boolean(jobId ?? wbsId));
    totalOf(lines.map((line) => lineAmount(line.qty, line.estPrice)));
    if (jobId) await requireJob(tx, jobId, warehouse.businessUnitId);
    if (wbsId) await this.budgets.requireWbs(tx, wbsId, warehouse.businessUnitId);
    return {
      businessUnitId: warehouse.businessUnitId,
      data: {
        jobId: jobId ?? null,
        wbsId: wbsId ?? null,
        departmentId: input.departmentId,
        warehouseId: input.warehouseId,
        purpose: input.purpose,
        needDate: new Date(input.needDate),
      },
    };
  }

  private async writeLines(
    tx: Tx,
    ctx: ActorContext,
    requisitionId: string,
    lines: CreateRequisitionDto['lines'],
  ): Promise<void> {
    await tx.purchaseRequisitionLine.createMany({
      data: lines.map((line, index) => ({
        ...line,
        notes: line.notes ?? null,
        organizationId: ctx.organizationId,
        requisitionId,
        lineNo: index + 1,
      })),
    });
  }
}

/** Tujuan Job harus Job yang berjalan di BU gudang tujuannya. */
async function requireJob(tx: Tx, id: string, businessUnitId: string): Promise<void> {
  const job = await tx.job.findFirst({
    where: { id, businessUnitId, status: { in: ['APPROVED', 'IN_PROGRESS'] } },
  });
  if (!job) {
    throw new BadRequestException({
      code: 'JOB_INVALID',
      message: 'Job tujuan harus sudah disetujui, belum selesai, dan di BU gudang tujuan',
    });
  }
}

const buys = (ctx: ActorContext) => ctx.roles.includes('PROCUREMENT');

const amountOf = ({ lines }: Row) =>
  totalOf(lines.map((line) => lineAmount(line.qty, line.estPrice)));

function readable(ctx: ActorContext): Prisma.PurchaseRequisitionWhereInput {
  const { own, units } = readableGoods(ctx, 'purchase-requisition-all.read');
  // Draft hanya urusan pengajunya.
  return units ? { OR: [own, { warehouse: units, status: { not: 'DRAFT' } }] } : own;
}

function commandsFor(ctx: ActorContext, row: Row): RequisitionCommand[] {
  const permissions = permissionsOf(ctx.roles);
  const mine =
    row.requestedBy === ctx.userId && permissions.includes('purchase-requisition.create');
  const closes = buys(ctx) ? ctx.buIds.includes(row.warehouse.businessUnitId) : mine;
  return [
    ...(mine && EDITABLE.includes(row.status) ? (['update', 'submit'] as const) : []),
    ...(mine && row.status === 'SUBMITTED' ? (['withdraw'] as const) : []),
    ...(closes && row.status === 'APPROVED' ? (['close'] as const) : []),
  ];
}

function toRow(row: Row): RequisitionRowDto {
  const { id, code, name } = row.warehouse;
  return {
    id: row.id,
    prNo: row.prNo,
    status: row.status as RequisitionStatus,
    department: row.department,
    warehouse: { id, code, name },
    purpose: row.purpose,
    needDate: row.needDate.toISOString().slice(0, 10),
    amount: amountOf(row).toFixed(),
    requestedBy: row.requester.displayName,
    createdAt: row.createdAt,
    version: row.version,
  };
}
