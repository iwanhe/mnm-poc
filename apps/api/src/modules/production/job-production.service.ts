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
import type { PostingPurpose } from '../finance/finance.dto.js';
import { JournalService } from '../finance/journal.service.js';
import { PostingRules } from '../finance/posting-rules.service.js';
import { ReservationService } from '../inventory/reservation.service.js';
import { StockPostingService } from '../inventory/stock-posting.service.js';
import {
  reference,
  stockItem,
  stockLot,
  toStockItem,
  toStockLot,
} from '../inventory/stock-select.js';
import type { StockMove } from '../inventory/stock.types.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { UomConverter } from '../master-data/uom-converter.service.js';
import { JobCosting } from './job-costing.service.js';
import type {
  CancelOutputDto,
  CreateReportDto,
  JobOutputDto,
  JobProductionDto,
  ProductionCommand,
  ProductionReportDto,
  ReceiveOutputDto,
  ReportStatus,
  SideOutputInput,
} from './job-production.dto.js';
import { jobSource, NOT_FOR_USE, outsideStorage, RUNNING } from './job-stock.js';
import { WorkRates } from './work-rates.service.js';

type Amount = InstanceType<typeof Decimal>;

const ZERO = new Decimal(0);

const job = {
  id: true,
  jobNo: true,
  status: true,
  version: true,
  businessUnitId: true,
  itemId: true,
  item: { select: { ...stockItem.select, lotControl: true } },
  qty: true,
  recipeVersionId: true,
  locationId: true,
  location: { select: { warehouseId: true } },
  operations: { include: { workCenter: reference }, orderBy: { seqNo: 'asc' } },
  reports: {
    include: { operation: { select: { name: true } }, creator: { select: { displayName: true } } },
    orderBy: { id: 'desc' },
  },
} as const satisfies Prisma.JobSelect;

type Job = Prisma.JobGetPayload<{ select: typeof job }>;
type Report = Job['reports'][number];

const output = {
  id: true,
  txnNo: true,
  txnDate: true,
  sourceType: true,
  sourceId: true,
  reference: true,
  item: stockItem,
  itemId: true,
  lot: stockLot,
  location: reference,
  qty: true,
  creator: { select: { displayName: true } },
  reversals: { select: { qty: true } },
} as const satisfies Prisma.StockLedgerSelect;

const serviceLine = {
  id: true,
  receiptNo: true,
  status: true,
  receiptDate: true,
  qty: true,
  orderLine: {
    select: {
      order: { select: { id: true, poNo: true, vendor: { select: { name: true } } } },
      requisitionLine: { select: { item: { select: { name: true } } } },
    },
  },
} as const satisfies Prisma.ServiceReceiptSelect;

/** Laporan produksi, penerimaan hasil sebagai lot, dan penyelesaian Job. */
@Injectable()
export class JobProduction {
  constructor(
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(JobCosting) private readonly costing: JobCosting,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(PostingRules) private readonly rules: PostingRules,
    @Inject(ReservationService) private readonly reservations: ReservationService,
    @Inject(StockPostingService) private readonly stock: StockPostingService,
    @Inject(UomConverter) private readonly converter: UomConverter,
    @Inject(WorkRates) private readonly rates: WorkRates,
  ) {}

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<JobProductionDto> {
    const row = await tx.job.findFirst({
      where: { id, businessUnitId: readableBusinessUnits(ctx) },
      select: job,
    });
    if (!row) throw documentNotFound();
    const { lotControl, ...item } = row.item;
    const received = await tx.stockLedger.findMany({
      where: { jobId: id, txnType: 'PROD_RECEIPT' },
      select: output,
      orderBy: { id: 'desc' },
    });
    const outputs = received.filter(({ sourceType }) => sourceType === 'JO').map(toOutput);
    const services = await tx.serviceReceipt.findMany({
      where: { jobId: id },
      select: serviceLine,
      orderBy: { receiptNo: 'desc' },
    });
    const seesCost = permissionsOf(ctx.roles).includes('work-rate.read');
    return {
      version: row.version,
      warehouseId: row.location.warehouseId,
      job: { id, docNo: row.jobNo },
      item: toStockItem(item),
      lotControl,
      qtyPlanned: row.qty.toFixed(),
      qtyGood: goodOf(row).toFixed(),
      qtyReceived: sumOf(
        outputs.filter(({ cancelled }) => !cancelled),
        (line) => new Decimal(line.qty),
      ).toFixed(),
      operations: row.operations.map((operation) => {
        const reports = posted(row).filter(({ operationId }) => operationId === operation.id);
        return {
          id: operation.id,
          name: operation.name,
          workCenter: operation.workCenter,
          plannedMachineHours: operation.machineHours.toFixed(),
          plannedLabourHours: operation.labourHours.toFixed(),
          machineHours: sumOf(reports, (report) => report.machineHours).toFixed(),
          labourHours: sumOf(reports, (report) => report.labourHours).toFixed(),
          qtyGood: sumOf(reports, (report) => report.qtyGood).toFixed(),
          qtyReject: sumOf(reports, (report) => report.qtyReject).toFixed(),
        };
      }),
      reports: row.reports.map((report) => ({
        ...toReport(report, seesCost),
        sideOutputs: received
          .filter(({ sourceType, sourceId }) => sourceType === 'LP' && sourceId === report.id)
          .map((line) => ({
            item: toStockItem(line.item),
            qty: line.qty.toFixed(),
            location: line.location,
            reference: line.reference,
          })),
      })),
      outputs,
      services: services.map((line) => ({
        id: line.id,
        receiptNo: line.receiptNo,
        order: { id: line.orderLine.order.id, docNo: line.orderLine.order.poNo },
        vendor: line.orderLine.order.vendor.name,
        itemName: line.orderLine.requisitionLine.item.name,
        receiptDate: line.receiptDate.toISOString().slice(0, 10),
        qty: line.qty.toFixed(),
        cancelled: line.status === 'CANCELLED',
      })),
      commands: commandsFor(ctx, row),
    };
  }

  async report(
    tx: Tx,
    ctx: ActorContext,
    jobId: string,
    { sideOutputs, ...input }: CreateReportDto,
  ): Promise<CreatedDocumentDto> {
    const row = await this.lock(tx, ctx, jobId);
    assertRunning(row);
    const operation = row.operations.find(({ id }) => id === input.operationId);
    if (!operation) throw invalid('OPERATION_UNKNOWN', 'Proses ini bukan bagian dari Job ini');
    if (input.reportDate > (await today(tx))) {
      throw invalid('DATE_IN_FUTURE', 'Tanggal laporan tidak boleh lebih dari hari ini');
    }
    const machineHours = new Decimal(input.machineHours);
    const labourHours = new Decimal(input.labourHours);
    const worked = machineHours.plus(labourHours);
    if (!operation.workCenterId && worked.greaterThan(0)) {
      throw invalid('VENDOR_OPERATION', 'Proses vendor tidak memakai jam mesin dan jam orang');
    }
    if (worked.plus(input.qtyGood).plus(input.qtyReject).isZero() && sideOutputs.length === 0) {
      throw invalid('REPORT_EMPTY', 'Isi hasil, jam kerja, atau waste');
    }

    const cost = await this.costOf(tx, operation.workCenterId, input.reportDate, {
      machineHours,
      labourHours,
    });
    const reportNo = await this.documents.nextNumber(tx, ctx, 'LP', row.businessUnitId);
    const { id } = await tx.productionReport.create({
      data: {
        ...input,
        ...cost,
        reportDate: new Date(input.reportDate),
        notes: input.notes ?? null,
        organizationId: ctx.organizationId,
        reportNo,
        jobId,
        createdBy: ctx.userId,
      },
      select: { id: true },
    });
    const journalId = await this.absorb(tx, ctx, row, { id, reportNo, ...input }, cost);
    if (journalId) await tx.productionReport.update({ where: { id }, data: { journalId } });
    if (sideOutputs.length > 0) {
      await this.stock.post(tx, ctx, {
        txnDate: input.reportDate,
        source: { type: 'LP', id, no: reportNo },
        moves: await this.sideMoves(tx, row, reportNo, sideOutputs),
      });
    }
    await this.touch(tx, jobId, 'IN_PROGRESS');
    await this.documents.record(tx, ctx, 'production_report', 'created', id, { reportNo });
    return { id, docNo: reportNo };
  }

  /** Membalik biaya dan stok laporan ini. Hasil yang sudah masuk stok tidak boleh menggantung. */
  async cancelReport(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    reason: string,
  ): Promise<void> {
    const found = await tx.productionReport.findUnique({ where: { id } });
    if (!found) throw documentNotFound();
    const row = await this.lock(tx, ctx, found.jobId);
    assertRunning(row);
    await this.documents.lock(tx, 'production_report', id, version);
    const report = row.reports.find((line) => line.id === id)!;
    if (report.status !== 'POSTED') throw wrongStatus('Laporan ini sudah dibatalkan');
    await tx.productionReport.update({
      where: { id },
      data: { status: 'CANCELLED', version: { increment: 1 } },
    });
    const left = goodOf({
      ...row,
      reports: row.reports.filter((line) => line.id !== id),
    });
    if (left.lessThan(await receivedQty(tx, row))) {
      throw new ConflictException({
        code: 'OUTPUT_RECEIVED',
        message: 'Hasil laporan ini sudah masuk stok. Batalkan penerimaan hasilnya dulu.',
      });
    }
    const date = await today(tx);
    if (report.journalId) {
      await this.journals.reverse(tx, ctx, report.journalId, {
        journalDate: date,
        description: `Pembatalan ${report.reportNo}: ${reason}`,
      });
    }
    const side = await tx.stockLedger.findMany({
      where: { sourceType: 'LP', sourceId: id, txnType: 'PROD_RECEIPT' },
      select: { id: true },
    });
    if (side.length > 0) {
      await this.stock.reverse(tx, ctx, {
        txnDate: date,
        source: { type: 'LP', id, no: report.reportNo },
        reference: reason,
        entries: side.map((line) => ({ ledgerId: line.id })),
      });
    }
    await this.touch(tx, row.id);
    await this.documents.record(tx, ctx, 'production_report', 'cancelled', id, { reason });
  }

  /** Gudang menerima hasil baik sebagai lot, dengan biaya estimasi (K-14). */
  async receive(
    tx: Tx,
    ctx: ActorContext,
    jobId: string,
    { version, qty, lotNo, locationId, binId }: ReceiveOutputDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, jobId, version);
    assertRunning(row);
    const ready = goodOf(row).minus(await receivedQty(tx, row));
    if (new Decimal(qty).greaterThan(ready)) {
      throw new ConflictException({
        code: 'OUTPUT_EXCEEDS',
        message: `Qty melebihi hasil baik yang belum diterima, ${ready.toFixed()}`,
      });
    }
    await requireLocation(tx, row, locationId, RECEIVABLE);
    if (lotNo) await assertOwnLot(tx, row, lotNo);
    const unitCost = await this.costing.unitCost(tx, ctx, jobId);
    await this.stock.post(tx, ctx, {
      txnDate: await today(tx),
      source: { ...jobSource(jobId), no: row.jobNo },
      moves: [
        {
          txnType: 'PROD_RECEIPT',
          itemId: row.itemId,
          qty,
          lotNo,
          locationId,
          binId,
          unitCost: unitCost.toFixed(),
          jobId,
        },
      ],
    });
    await this.touch(tx, jobId, 'IN_PROGRESS');
    await this.documents.record(tx, ctx, 'job', 'output_received', jobId, { qty, lotNo });
  }

  async cancelOutput(
    tx: Tx,
    ctx: ActorContext,
    jobId: string,
    { version, ledgerId, reason }: CancelOutputDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, jobId, version);
    assertRunning(row);
    const found = await tx.stockLedger.count({
      where: { id: ledgerId, jobId, txnType: 'PROD_RECEIPT', sourceType: 'JO' },
    });
    if (found === 0) throw documentNotFound();
    await this.stock.reverse(tx, ctx, {
      txnDate: await today(tx),
      source: { ...jobSource(jobId), no: row.jobNo },
      reference: reason,
      entries: [{ ledgerId }],
    });
    await this.touch(tx, jobId);
    await this.documents.record(tx, ctx, 'job', 'output_cancelled', jobId, { ledgerId, reason });
  }

  /** Setelah selesai, Job tidak menerima material dan hasil lagi. Biayanya masih bisa menyusul. */
  async complete(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (row.status !== 'IN_PROGRESS')
      throw wrongStatus('Hanya Job berjalan yang bisa diselesaikan');
    const held = await this.reservations.held(tx, jobSource(id));
    const staged = await tx.stockBalance.count({
      where: { id: { in: [...held.keys()] }, ...outsideStorage(row.locationId) },
    });
    if (staged > 0) {
      throw wrongStatus(
        'Masih ada material di staging atau vendor. Pakai atau kembalikan ke gudang dulu.',
      );
    }
    const running = await tx.job.findFirst({
      where: { parentJobId: id, status: { in: [...RUNNING] } },
      select: { jobNo: true },
    });
    if (running) throw wrongStatus(`Job turunan ${running.jobNo} belum selesai`);
    await this.reservations.release(tx, jobSource(id));
    await this.touch(tx, id, 'COMPLETED');
    await this.documents.record(tx, ctx, 'job', 'completed', id);
  }

  async resume(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (row.status !== 'COMPLETED') throw wrongStatus('Hanya Job selesai yang bisa dilanjutkan');
    await this.touch(tx, id, 'IN_PROGRESS');
    await this.documents.record(tx, ctx, 'job', 'resumed', id);
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version?: number): Promise<Job> {
    await this.documents.lock(tx, 'job', id, version);
    const row = await tx.job.findUniqueOrThrow({ where: { id }, select: job });
    assertCanActIn(ctx, row.businessUnitId);
    return row;
  }

  private async touch(tx: Tx, id: string, status?: 'IN_PROGRESS' | 'COMPLETED'): Promise<void> {
    await tx.job.update({
      where: { id },
      data: { ...(status && { status }), version: { increment: 1 } },
    });
  }

  /** Jam kerja kali tarif di tanggal laporan. Mesin yang belum bertarif berbiaya nol (K-10). */
  private async costOf(
    tx: Tx,
    workCenterId: string | null,
    date: string,
    hours: { machineHours: Amount; labourHours: Amount },
  ) {
    const rate =
      workCenterId === null
        ? undefined
        : (await this.rates.current(tx, [workCenterId], date)).get(workCenterId);
    const times = (qty: Amount, price: Amount | undefined) =>
      qty.times(price ?? 0).toDecimalPlaces(2);
    return {
      machineCost: times(hours.machineHours, rate?.machineRate),
      labourCost: times(hours.labourHours, rate?.labourRate),
      overheadCost: times(hours.machineHours, rate?.overheadRate),
    };
  }

  /** Biaya jam masuk barang dalam proses Job, lawannya biaya yang diserap. */
  private async absorb(
    tx: Tx,
    ctx: ActorContext,
    { id: jobId, jobNo, businessUnitId }: Job,
    report: { id: string; reportNo: string; reportDate: string },
    cost: { machineCost: Amount; labourCost: Amount; overheadCost: Amount },
  ): Promise<string | null> {
    const parts = (
      [
        ['MACHINE_ABSORBED', cost.machineCost],
        ['LABOUR_ABSORBED', cost.labourCost],
        ['OVERHEAD_ABSORBED', cost.overheadCost],
      ] as [PostingPurpose, Amount][]
    ).filter(([, amount]) => amount.greaterThan(0));
    if (parts.length === 0) return null;
    const line = async (purpose: PostingPurpose, debit: Amount, credit: Amount) => ({
      accountId: await this.rules.accountFor(tx, { purpose, businessUnitId }),
      businessUnitId,
      // Hanya barang dalam proses yang menyebut Job, supaya saldonya per Job bisa dibaca langsung.
      jobId: purpose === 'WIP' ? jobId : null,
      debit: debit.toFixed(),
      credit: credit.toFixed(),
    });
    const lines = [
      await line(
        'WIP',
        sumOf(parts, ([, amount]) => amount),
        ZERO,
      ),
    ];
    for (const [purpose, amount] of parts) lines.push(await line(purpose, ZERO, amount));
    const journal = await this.journals.post(tx, ctx, {
      journalDate: report.reportDate,
      businessUnitId,
      description: `Biaya konversi ${report.reportNo}, Job ${jobNo}`,
      source: { type: 'PRODUCTION_REPORT', id: report.id },
      lines,
    });
    return journal.id;
  }

  /**
   * Waste masuk lokasi waste atau aval tanpa nilai. Lokasi bernilai hanya untuk hasil samping
   * menurut recipe, dengan harga rata-ratanya. Item yang wajib lot memakai nomor laporannya.
   */
  private async sideMoves(
    tx: Tx,
    row: Job,
    reportNo: string,
    lines: SideOutputInput[],
  ): Promise<StockMove[]> {
    const moves: StockMove[] = [];
    for (const { itemId, qty, uomId, locationId, binId } of lines) {
      if (itemId === row.itemId) {
        throw invalid('ITEM_INVALID', 'Hasil utama Job tidak dicatat sebagai waste');
      }
      const type = await requireLocation(tx, row, locationId, [...RECEIVABLE, ...WASTE]);
      if (!WASTE.includes(type)) {
        const byProduct = await tx.recipeComponent.count({
          where: { versionId: row.recipeVersionId, kind: 'BY_PRODUCT', itemId },
        });
        if (byProduct === 0) {
          throw invalid(
            'NOT_BY_PRODUCT',
            'Item ini bukan hasil samping di recipe. Pilih lokasi waste.',
          );
        }
      }
      const item = await tx.item.findUnique({
        where: { id: itemId },
        select: { uomId: true, lotControl: true },
      });
      if (!item) throw invalid('ITEM_INVALID', 'Item tidak dikenal');
      const from = uomId ?? item.uomId;
      const converted = await this.converter.convert(tx, {
        itemId,
        fromUomId: from,
        toUomId: item.uomId,
        quantity: new Decimal(qty),
      });
      const uom = await tx.uom.findUniqueOrThrow({ where: { id: from } });
      moves.push({
        txnType: 'PROD_RECEIPT',
        itemId,
        qty: converted.toFixed(),
        locationId,
        binId,
        jobId: row.id,
        lotNo: item.lotControl ? reportNo : null,
        reference: from === item.uomId ? null : `${new Decimal(qty).toFixed()} ${uom.code}`,
      });
    }
    return moves;
  }
}

const WASTE: readonly string[] = ['WASTE', 'AVAL'];
const ALL_TYPES = [
  'RM',
  'FG',
  'FG_INSPECTION',
  'WIP_STAGING',
  'SPAREPART',
  'BBM',
  'TRIAL_RND',
  'GENERAL',
];
const RECEIVABLE: readonly string[] = ALL_TYPES.filter(
  (type) => type === 'FG_INSPECTION' || !NOT_FOR_USE.includes(type),
);

/** Lokasi di gudang Job. Hasilnya jenis lokasinya. */
async function requireLocation(
  tx: Tx,
  row: Job,
  id: string,
  types: readonly string[],
): Promise<string> {
  const location = await tx.location.findFirst({
    where: { id, warehouseId: row.location.warehouseId, type: { in: [...types] } },
  });
  if (!location) {
    throw invalid('PLACE_UNKNOWN', 'Lokasinya harus di gudang Job ini dan sesuai jenis barangnya');
  }
  return location.type;
}

/** Keputusan QC berlaku per lot, jadi satu lot hanya berisi hasil satu Job. */
async function assertOwnLot(tx: Tx, { id, itemId }: Job, lotNo: string): Promise<void> {
  const other = await tx.stockLedger.count({
    where: { itemId, lot: { lotNo }, OR: [{ jobId: null }, { jobId: { not: id } }] },
  });
  if (other > 0) {
    throw new ConflictException({
      code: 'LOT_IN_USE',
      message: `Lot ${lotNo} sudah dipakai di luar Job ini. Pakai nomor lot lain.`,
    });
  }
}

const posted = ({ reports }: Pick<Job, 'reports'>) =>
  reports.filter(({ status }) => status === 'POSTED');

/** Hasil baik yang bisa masuk stok: hasil proses terakhir. */
function goodOf(row: Pick<Job, 'operations' | 'reports'>): Amount {
  const last = row.operations.at(-1);
  return sumOf(
    posted(row).filter(({ operationId }) => operationId === last?.id),
    ({ qtyGood }) => qtyGood,
  );
}

async function receivedQty(tx: Tx, { id }: Job): Promise<Amount> {
  const rows = await tx.stockLedger.findMany({
    where: { jobId: id, txnType: 'PROD_RECEIPT', sourceType: 'JO' },
    select: { qty: true, reversals: { select: { qty: true } } },
  });
  return sumOf(rows, ({ qty, reversals }) => qty.plus(sumOf(reversals, (line) => line.qty)));
}

const sumOf = <T>(rows: readonly T[], value: (row: T) => Amount): Amount =>
  rows.reduce((total, row) => total.plus(value(row)), ZERO);

function assertRunning({ status }: Job): void {
  if (!RUNNING.includes(status)) {
    throw wrongStatus('Produksi hanya dicatat di Job yang sudah disetujui dan belum selesai');
  }
}

function commandsFor(ctx: ActorContext, row: Job): ProductionCommand[] {
  if (!ctx.buIds.includes(row.businessUnitId)) return [];
  const permissions = permissionsOf(ctx.roles);
  const running = RUNNING.includes(row.status);
  const completes = permissions.includes('job.complete');
  return [
    ...(running && permissions.includes('production-report.create') ? (['report'] as const) : []),
    ...(running && permissions.includes('job-output.receive') ? (['receive'] as const) : []),
    ...(completes && row.status === 'IN_PROGRESS' ? (['complete'] as const) : []),
    ...(completes && row.status === 'COMPLETED' ? (['resume'] as const) : []),
  ];
}

const toReport = (report: Report, seesCost: boolean): Omit<ProductionReportDto, 'sideOutputs'> => ({
  id: report.id,
  reportNo: report.reportNo,
  status: report.status as ReportStatus,
  operation: report.operation.name,
  reportDate: report.reportDate.toISOString().slice(0, 10),
  shift: report.shift,
  qtyGood: report.qtyGood.toFixed(),
  qtyReject: report.qtyReject.toFixed(),
  machineHours: report.machineHours.toFixed(),
  labourHours: report.labourHours.toFixed(),
  cost: seesCost
    ? {
        machine: report.machineCost.toFixed(2),
        labour: report.labourCost.toFixed(2),
        overhead: report.overheadCost.toFixed(2),
      }
    : null,
  notes: report.notes,
  createdBy: report.creator.displayName,
  version: report.version,
});

const toOutput = (row: Prisma.StockLedgerGetPayload<{ select: typeof output }>): JobOutputDto => ({
  ledgerId: row.id,
  txnNo: row.txnNo,
  txnDate: row.txnDate.toISOString().slice(0, 10),
  lot: toStockLot(row.lot),
  location: row.location,
  qty: row.qty.toFixed(),
  cancelled: row.reversals.length > 0,
  createdBy: row.creator.displayName,
});

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
