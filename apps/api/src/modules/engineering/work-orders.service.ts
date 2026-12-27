import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import {
  documentNotFound,
  DocumentsService,
  today,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import type { VersionDto } from '../../platform/http/fields.js';
import type { PostingPurpose } from '../finance/finance.dto.js';
import { type JournalLineInput, JournalService } from '../finance/journal.service.js';
import { PostingRules } from '../finance/posting-rules.service.js';
import { requireStockItems } from '../inventory/goods-access.js';
import { StockPostingService } from '../inventory/stock-posting.service.js';
import {
  reference,
  stockItem,
  stockLot,
  toStockItem,
  toStockLot,
} from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { stockBalance, toBalance } from '../inventory/stock-select.js';
import type { StockBalanceDto } from '../inventory/stock.dto.js';
import { NOT_FOR_USE } from '../production/job-stock.js';
import { WorkRates } from '../production/work-rates.service.js';
import { BudgetControl } from './budget-control.service.js';
import type { ProjectCostType } from './project-budgets.dto.js';
import { toWbsLink, wbsLink } from './wbs-link.dto.js';
import type {
  AddWorkOrderMaterialDto,
  CancelWorkOrderReportDto,
  CreateWorkOrderDto,
  CreateWorkOrderReportDto,
  IssueWorkOrderDto,
  ListWorkOrdersQuery,
  ReturnWorkOrderMaterialDto,
  UpdateWorkOrderDto,
  WorkOrderCommand,
  WorkOrderContentDto,
  WorkOrderDetailDto,
  WorkOrderPageDto,
  WorkOrderReasonDto,
  WorkOrderRowDto,
  WorkOrderStatus,
  WorkOrderType,
} from './work-orders.dto.js';

type Amount = InstanceType<typeof Decimal>;

const ZERO = new Decimal(0);
const SOURCE = 'WO';

const summary = {
  id: true,
  woNo: true,
  type: true,
  status: true,
  wbsId: true,
  wbs: {
    select: {
      ...wbsLink.select,
      project: { select: { id: true, projectNo: true, businessUnitId: true } },
    },
  },
  description: true,
  startDate: true,
  endDate: true,
  version: true,
} as const satisfies Prisma.WorkOrderSelect;

const full = {
  ...summary,
  createdAt: true,
  creator: { select: { displayName: true } },
  operations: {
    include: {
      workCenter: reference,
      reports: { include: { creator: { select: { displayName: true } } } },
    },
    orderBy: { seqNo: 'asc' },
  },
  materials: { include: { item: stockItem }, orderBy: { id: 'asc' } },
} as const satisfies Prisma.WorkOrderSelect;

type Row = Prisma.WorkOrderGetPayload<{ select: typeof summary }>;
type Full = Prisma.WorkOrderGetPayload<{ select: typeof full }>;

/** Work Order di bawah WBS. Material dan jamnya langsung menjadi biaya proyek (REQ-20.7). */
@Injectable()
export class WorkOrdersService {
  constructor(
    @Inject(BudgetControl) private readonly budgets: BudgetControl,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(PostingRules) private readonly rules: PostingRules,
    @Inject(StockPostingService) private readonly stock: StockPostingService,
    @Inject(WorkRates) private readonly rates: WorkRates,
  ) {}

  async list(tx: Tx, ctx: ActorContext, query: ListWorkOrdersQuery): Promise<WorkOrderPageDto> {
    const { search, status, projectId, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.WorkOrderWhereInput = {
      wbs: {
        project: {
          businessUnitId: readableBusinessUnits(ctx),
          ...(projectId && { id: projectId }),
        },
      },
      ...(status && { status }),
      ...(search && {
        OR: [
          { woNo: contains },
          { description: contains },
          { wbs: { name: contains } },
          { wbs: { project: { OR: [{ projectNo: contains }, { name: contains }] } } },
        ],
      }),
    };
    const rows = await tx.workOrder.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.workOrder.count({ where }) };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<WorkOrderDetailDto> {
    const row = await tx.workOrder.findFirst({
      where: { id, wbs: { project: { businessUnitId: readableBusinessUnits(ctx) } } },
      select: full,
    });
    if (!row) throw documentNotFound();
    const priced = permissionsOf(ctx.roles).includes('project-cost.read');
    const issues = await issuesOf(tx, id);
    return {
      ...toRow(row),
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      operations: row.operations.map((operation) => {
        const posted = operation.reports.filter(({ status }) => status === 'POSTED');
        return {
          id: operation.id,
          name: operation.name,
          workCenter: operation.workCenter,
          plannedMachineHours: operation.machineHours.toFixed(),
          plannedLabourHours: operation.labourHours.toFixed(),
          machineHours: sumOf(posted, (report) => report.machineHours).toFixed(),
          labourHours: sumOf(posted, (report) => report.labourHours).toFixed(),
        };
      }),
      materials: row.materials.map(({ itemId, item, qty }) => ({
        item: toStockItem(item),
        qtyPlanned: qty.toFixed(),
        qtyIssued: issuedOf(issues, itemId).toFixed(),
      })),
      issues: issues
        .filter(({ left }) => left.greaterThan(0))
        .map((line) => ({
          ledgerId: line.id,
          txnNo: line.txnNo,
          txnDate: isoDate(line.txnDate),
          item: toStockItem(line.item),
          lot: toStockLot(line.lot),
          qty: line.left.toFixed(),
          value: priced ? line.value.toFixed(2) : null,
        })),
      reports: row.operations
        .flatMap(({ name, reports }) => reports.map((report) => ({ ...report, operation: name })))
        .sort((a, b) => (a.id < b.id ? 1 : -1))
        .map((report) => ({
          id: report.id,
          reportNo: report.reportNo,
          cancelled: report.status === 'CANCELLED',
          operation: report.operation,
          reportDate: isoDate(report.reportDate),
          machineHours: report.machineHours.toFixed(),
          labourHours: report.labourHours.toFixed(),
          cost: priced
            ? report.machineCost.plus(report.labourCost).plus(report.overheadCost).toFixed(2)
            : null,
          notes: report.notes,
          createdBy: report.creator.displayName,
        })),
      commands: commandsFor(ctx, row, issues),
    };
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    { wbsId, ...content }: CreateWorkOrderDto,
  ): Promise<CreatedDocumentDto> {
    const wbs = await tx.wbs.findUnique({ where: { id: wbsId }, include: { project: true } });
    if (!wbs) throw documentNotFound();
    const { businessUnitId } = wbs.project;
    assertCanActIn(ctx, businessUnitId);
    await this.budgets.requireWbs(tx, wbsId, businessUnitId);
    await assertContent(tx, businessUnitId, content);
    const woNo = await this.documents.nextNumber(tx, ctx, 'WO', businessUnitId);
    const { id } = await tx.workOrder.create({
      data: {
        ...headerOf(content),
        organizationId: ctx.organizationId,
        woNo,
        wbsId,
        createdBy: ctx.userId,
      },
      select: { id: true },
    });
    await writeLines(tx, ctx, id, content);
    await this.documents.record(tx, ctx, 'work_order', 'created', id, { woNo });
    return { id, docNo: woNo };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, ...content }: UpdateWorkOrderDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (row.status !== 'DRAFT') throw wrongStatus('Hanya draft yang bisa diubah');
    await assertContent(tx, row.wbs.project.businessUnitId, content);
    await tx.workOrderOperation.deleteMany({ where: { workOrderId: id } });
    await tx.workOrderMaterial.deleteMany({ where: { workOrderId: id } });
    await writeLines(tx, ctx, id, content);
    await tx.workOrder.update({
      where: { id },
      data: { ...headerOf(content), version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'work_order', 'updated', id);
  }

  /** Rencana jamnya dinilai dengan tarif hari ini, lalu ikut memegang anggaran. */
  async release(tx: Tx, ctx: ActorContext, id: string, { version }: VersionDto): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (row.status !== 'DRAFT') throw wrongStatus('Hanya draft yang bisa dirilis');
    if (row.operations.length + row.materials.length === 0) {
      throw invalid('WORK_ORDER_EMPTY', 'Isi proses atau materialnya dulu');
    }
    const date = await today(tx);
    await this.budgets.guard(tx, [row.wbsId], async () => {
      for (const operation of row.operations) {
        await tx.workOrderOperation.update({
          where: { id: operation.id },
          data: await this.rates.costOf(tx, operation.workCenterId, date, operation),
        });
      }
      await this.touch(tx, id, 'RELEASED');
    });
    await this.documents.record(tx, ctx, 'work_order', 'released', id);
  }

  async cancel(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, reason }: WorkOrderReasonDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (!cancellable(row, await issuesOf(tx, id))) {
      throw wrongStatus('Work Order yang sudah punya biaya tidak bisa dibatalkan');
    }
    await this.touch(tx, id, 'CANCELLED');
    await this.documents.record(tx, ctx, 'work_order', 'cancelled', id, { reason });
  }

  async addMaterial(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, itemId, qty }: AddWorkOrderMaterialDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertRunning(row);
    await requireStockItems(tx, [{ itemId }]);
    const { organizationId } = ctx;
    await tx.workOrderMaterial.upsert({
      where: { organizationId_workOrderId_itemId: { organizationId, workOrderId: id, itemId } },
      create: { organizationId, workOrderId: id, itemId, qty },
      update: { qty: { increment: qty } },
    });
    await this.touch(tx, id);
    await this.documents.record(tx, ctx, 'work_order', 'material_added', id, { itemId, qty });
  }

  /** Stok yang bisa dikeluarkan untuk material yang masih kurang, dari lot yang paling lama. */
  async usableStock(tx: Tx, ctx: ActorContext, id: string): Promise<StockBalanceDto[]> {
    const { materials } = await this.detail(tx, ctx, id);
    const { wbs } = await tx.workOrder.findUniqueOrThrow({
      where: { id },
      select: { wbs: { select: { project: { select: { businessUnitId: true } } } } },
    });
    const open = materials.filter((line) =>
      new Decimal(line.qtyPlanned).greaterThan(line.qtyIssued),
    );
    const rows = await tx.stockBalance.findMany({
      where: {
        itemId: { in: open.map(({ item }) => item.id) },
        qtyOnHand: { gt: 0 },
        ...usableIn(wbs.project.businessUnitId),
      },
      select: stockBalance,
      orderBy: [{ item: { code: 'asc' } }, { lot: { createdAt: 'asc' } }, { id: 'asc' }],
    });
    return rows.map(toBalance).filter(({ qtyAvailable }) => Number(qtyAvailable) > 0);
  }

  /** Sebatas rencana materialnya. Lebihnya ditambah dulu oleh Manajer Proyek. */
  async issue(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, lines }: IssueWorkOrderDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertRunning(row);
    const { businessUnitId } = row.wbs.project;
    if (new Set(lines.map(({ balanceId }) => balanceId)).size < lines.length) {
      throw invalid('LINE_DUPLICATE', 'Stok yang sama cukup ditulis di satu baris');
    }
    const balances = await tx.stockBalance.findMany({
      where: {
        id: { in: lines.map(({ balanceId }) => balanceId) },
        ...usableIn(businessUnitId),
      },
    });
    const wanted = new Map<string, Amount>();
    const moves = lines.map(({ balanceId, qty }) => {
      const balance = balances.find((line) => line.id === balanceId);
      if (!balance || !row.materials.some(({ itemId }) => itemId === balance.itemId)) {
        throw invalid(
          'STOCK_MISMATCH',
          'Pilih stok material Work Order ini, siap pakai, di gudang BU proyeknya',
        );
      }
      wanted.set(balance.itemId, new Decimal(qty).plus(wanted.get(balance.itemId) ?? 0));
      const { itemId, locationId, binId, lotId } = balance;
      return { txnType: 'ISSUE', itemId, qty, locationId, binId, lotId, wbsId: row.wbsId } as const;
    });
    const issues = await issuesOf(tx, id);
    for (const { itemId, item, qty } of row.materials) {
      const total = issuedOf(issues, itemId).plus(wanted.get(itemId) ?? 0);
      if (wanted.has(itemId) && total.greaterThan(qty)) {
        throw new ConflictException({
          code: 'ISSUE_EXCEEDS',
          message: `Qty ${item.code} melebihi rencana Work Order, ${qty.toFixed()}`,
        });
      }
    }
    await this.budgets.guard(tx, [row.wbsId], async () => {
      await this.stock.post(tx, ctx, {
        txnDate: await today(tx),
        source: { type: SOURCE, id, no: row.woNo },
        moves,
      });
    });
    await this.touch(tx, id, 'IN_PROGRESS');
    await this.documents.record(tx, ctx, 'work_order', 'issued', id);
  }

  async returnMaterial(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, ledgerId, qty, reason }: ReturnWorkOrderMaterialDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertRunning(row);
    if (!(await issuesOf(tx, id)).some((line) => line.id === ledgerId)) throw documentNotFound();
    await this.stock.reverse(tx, ctx, {
      txnDate: await today(tx),
      source: { type: SOURCE, id, no: row.woNo },
      reference: reason,
      entries: [{ ledgerId, qty }],
    });
    await this.touch(tx, id);
    await this.documents.record(tx, ctx, 'work_order', 'returned', id, { ledgerId, qty, reason });
  }

  async report(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { operationId, reportDate, machineHours, labourHours, notes }: CreateWorkOrderReportDto,
  ): Promise<CreatedDocumentDto> {
    const row = await this.lock(tx, ctx, id);
    assertRunning(row);
    const operation = row.operations.find((line) => line.id === operationId);
    if (!operation) throw invalid('OPERATION_UNKNOWN', 'Proses ini bukan bagian dari Work Order');
    if (reportDate > (await today(tx))) {
      throw invalid('DATE_IN_FUTURE', 'Tanggal laporan tidak boleh lebih dari hari ini');
    }
    const hours = {
      machineHours: new Decimal(machineHours),
      labourHours: new Decimal(labourHours),
    };
    if (hours.machineHours.plus(hours.labourHours).isZero()) {
      throw invalid('REPORT_EMPTY', 'Isi jam mesin atau jam orang');
    }
    const cost = await this.rates.costOf(tx, operation.workCenterId, reportDate, hours);
    const reportNo = await this.documents.nextNumber(tx, ctx, 'LK', row.wbs.project.businessUnitId);
    // Jam yang dilaporkan mengurangi sisa rencana, jadi keduanya diperiksa bersama.
    const reportId = await this.budgets.guard(tx, [row.wbsId], async () => {
      const report = await tx.workOrderReport.create({
        data: {
          ...hours,
          ...cost,
          organizationId: ctx.organizationId,
          reportNo,
          operationId,
          reportDate: new Date(reportDate),
          notes: notes ?? null,
          createdBy: ctx.userId,
        },
        select: { id: true },
      });
      const source = { id: report.id, reportNo, reportDate };
      const journalId = await this.charge(tx, ctx, row, source, cost);
      if (journalId) {
        await tx.workOrderReport.update({ where: { id: report.id }, data: { journalId } });
      }
      return report.id;
    });
    await this.touch(tx, id, 'IN_PROGRESS');
    await this.documents.record(tx, ctx, 'work_order', 'reported', id, { reportNo });
    return { id: reportId, docNo: reportNo };
  }

  async cancelReport(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, reportId, reason }: CancelWorkOrderReportDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertRunning(row);
    const report = row.operations.flatMap(({ reports }) => reports).find((r) => r.id === reportId);
    if (!report) throw documentNotFound();
    if (report.status !== 'POSTED') throw wrongStatus('Laporan ini sudah dibatalkan');
    await tx.workOrderReport.update({
      where: { id: reportId },
      data: { status: 'CANCELLED', version: { increment: 1 } },
    });
    if (report.journalId) {
      await this.journals.reverse(tx, ctx, report.journalId, {
        journalDate: await today(tx),
        description: `Pembatalan ${report.reportNo}: ${reason}`,
      });
    }
    await this.touch(tx, id);
    await this.documents.record(tx, ctx, 'work_order', 'report_cancelled', id, {
      reportNo: report.reportNo,
      reason,
    });
  }

  async complete(tx: Tx, ctx: ActorContext, id: string, { version }: VersionDto): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (row.status !== 'IN_PROGRESS') {
      throw wrongStatus('Hanya Work Order berjalan yang bisa diselesaikan');
    }
    await this.touch(tx, id, 'COMPLETED');
    await this.documents.record(tx, ctx, 'work_order', 'completed', id);
  }

  async resume(tx: Tx, ctx: ActorContext, id: string, { version }: VersionDto): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (row.status !== 'COMPLETED') throw wrongStatus('Work Order ini belum selesai');
    await this.budgets.guard(tx, [row.wbsId], () => this.touch(tx, id, 'IN_PROGRESS'));
    await this.documents.record(tx, ctx, 'work_order', 'resumed', id);
  }

  /** Biaya jam masuk biaya proyek, lawannya biaya yang diserap. */
  private async charge(
    tx: Tx,
    ctx: ActorContext,
    { woNo, wbsId, wbs }: Full,
    report: { id: string; reportNo: string; reportDate: string },
    cost: { machineCost: Amount; labourCost: Amount; overheadCost: Amount },
  ): Promise<string | null> {
    const { businessUnitId } = wbs.project;
    const accountFor = (purpose: PostingPurpose) =>
      this.rules.accountFor(tx, { purpose, businessUnitId });
    const parts = (
      [
        ['MACHINE', 'MACHINE_ABSORBED', cost.machineCost],
        ['LABOUR', 'LABOUR_ABSORBED', cost.labourCost],
        ['OVERHEAD', 'OVERHEAD_ABSORBED', cost.overheadCost],
      ] as [ProjectCostType, PostingPurpose, Amount][]
    ).filter(([, , amount]) => amount.greaterThan(0));
    if (parts.length === 0) return null;
    const accountId = await accountFor('PROJECT_COST');
    const lines: JournalLineInput[] = parts.map(([projectCostType, , amount]) => ({
      accountId,
      businessUnitId,
      wbsId,
      projectCostType,
      debit: amount.toFixed(2),
      credit: '0',
    }));
    for (const [, purpose, amount] of parts) {
      lines.push({
        accountId: await accountFor(purpose),
        businessUnitId,
        debit: '0',
        credit: amount.toFixed(2),
      });
    }
    const journal = await this.journals.post(tx, ctx, {
      journalDate: report.reportDate,
      businessUnitId,
      description: `Jam kerja ${report.reportNo}, ${woNo}, ${wbs.project.projectNo}`,
      source: { type: 'WORK_ORDER_REPORT', id: report.id },
      lines,
    });
    return journal.id;
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version?: number): Promise<Full> {
    await this.documents.lock(tx, 'work_order', id, version);
    const row = await tx.workOrder.findUniqueOrThrow({ where: { id }, select: full });
    assertCanActIn(ctx, row.wbs.project.businessUnitId);
    return row;
  }

  private async touch(tx: Tx, id: string, status?: WorkOrderStatus): Promise<void> {
    await tx.workOrder.update({
      where: { id },
      data: { ...(status && { status }), version: { increment: 1 } },
    });
  }
}

const RUNNING: readonly string[] = ['RELEASED', 'IN_PROGRESS'];

function assertRunning({ status }: Row): void {
  if (!RUNNING.includes(status)) {
    throw wrongStatus(
      'Material dan jam kerja hanya untuk Work Order yang dirilis dan belum selesai',
    );
  }
}

function headerOf({ type, description, startDate, endDate }: WorkOrderContentDto) {
  if (endDate < startDate) {
    throw invalid('DATES_INVALID', 'Tanggal selesai tidak boleh sebelum tanggal mulai');
  }
  return { type, description, startDate: new Date(startDate), endDate: new Date(endDate) };
}

async function assertContent(
  tx: Tx,
  businessUnitId: string,
  { operations, materials }: WorkOrderContentDto,
): Promise<void> {
  if (materials.length > 0) await requireStockItems(tx, materials);
  if (operations.some((line) => Number(line.machineHours) + Number(line.labourHours) === 0)) {
    throw invalid('HOURS_REQUIRED', 'Isi rencana jam mesin atau jam orang di setiap proses');
  }
  const ids = [...new Set(operations.map(({ workCenterId }) => workCenterId))];
  const found = await tx.workCenter.count({
    where: { id: { in: ids }, active: true, businessUnitId },
  });
  if (found < ids.length) {
    throw invalid('WORK_CENTER_INVALID', 'Mesin atau kelompok kerja harus aktif dan di BU proyek');
  }
}

async function writeLines(
  tx: Tx,
  { organizationId }: ActorContext,
  workOrderId: string,
  { operations, materials }: WorkOrderContentDto,
): Promise<void> {
  await tx.workOrderOperation.createMany({
    data: operations.map((line, index) => ({
      ...line,
      organizationId,
      workOrderId,
      seqNo: index + 1,
    })),
  });
  await tx.workOrderMaterial.createMany({
    data: materials.map((line) => ({ ...line, organizationId, workOrderId })),
  });
}

/** Material yang dikeluarkan, dengan qty dan nilai setelah dikurangi yang dikembalikan. */
async function issuesOf(tx: Tx, id: string) {
  const rows = await tx.stockLedger.findMany({
    where: { sourceType: SOURCE, sourceId: id, txnType: 'ISSUE' },
    select: {
      id: true,
      txnNo: true,
      txnDate: true,
      itemId: true,
      item: stockItem,
      lot: stockLot,
      qty: true,
      contraValue: true,
      reversals: { select: { qty: true, contraValue: true } },
    },
    orderBy: { id: 'desc' },
  });
  return rows.map(({ qty, contraValue, reversals, ...row }) => ({
    ...row,
    left: qty.plus(sumOf(reversals, (line) => line.qty)).negated(),
    value: contraValue.plus(sumOf(reversals, (line) => line.contraValue)).negated(),
  }));
}

type Issue = Awaited<ReturnType<typeof issuesOf>>[number];

const issuedOf = (issues: Issue[], itemId: string) =>
  sumOf(
    issues.filter((line) => line.itemId === itemId),
    ({ left }) => left,
  );

const sumOf = <T>(rows: readonly T[], value: (row: T) => Amount): Amount =>
  rows.reduce((total, row) => total.plus(value(row)), ZERO);

const cancellable = ({ status, operations }: Full, issues: Issue[]) =>
  status === 'DRAFT' ||
  (RUNNING.includes(status) &&
    issues.every(({ left }) => left.isZero()) &&
    operations.every(({ reports }) => reports.every((report) => report.status === 'CANCELLED')));

function commandsFor(ctx: ActorContext, row: Full, issues: Issue[]): WorkOrderCommand[] {
  if (!ctx.buIds.includes(row.wbs.project.businessUnitId)) return [];
  const permissions = permissionsOf(ctx.roles);
  const running = RUNNING.includes(row.status);
  const manages = permissions.includes('work-order.manage');
  return [
    ...(manages && row.status === 'DRAFT' ? (['update', 'release'] as const) : []),
    ...(manages && cancellable(row, issues) ? (['cancel'] as const) : []),
    ...(manages && running ? (['add-material'] as const) : []),
    ...(running && row.materials.length > 0 && permissions.includes('work-order.issue')
      ? (['issue'] as const)
      : []),
    ...(running && row.operations.length > 0 && permissions.includes('work-order.report')
      ? (['report'] as const)
      : []),
    ...(manages && row.status === 'IN_PROGRESS' ? (['complete'] as const) : []),
    ...(manages && row.status === 'COMPLETED' ? (['resume'] as const) : []),
  ];
}

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

const toRow = (row: Row): WorkOrderRowDto => ({
  id: row.id,
  woNo: row.woNo,
  type: row.type as WorkOrderType,
  status: row.status as WorkOrderStatus,
  wbs: toWbsLink(row.wbs),
  description: row.description,
  startDate: isoDate(row.startDate),
  endDate: isoDate(row.endDate),
  version: row.version,
});

const invalid = (code: string, message: string) => new BadRequestException({ code, message });

/** Milik sendiri dan siap pakai di gudang BU ini. Staging produksi memegang material Job. */
const usableIn = (businessUnitId: string) =>
  ({
    ownerCustomerId: null,
    location: {
      active: true,
      type: { notIn: [...NOT_FOR_USE, 'WIP_STAGING'] },
      warehouse: { businessUnitId },
    },
  }) satisfies Prisma.StockBalanceWhereInput;
