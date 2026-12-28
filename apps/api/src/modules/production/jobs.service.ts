import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  type OnModuleInit,
} from '@nestjs/common';
import { assertNotClosing } from '../sales/order-closing.js';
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
import { ReservationService } from '../inventory/reservation.service.js';
import { reference, stockItem, toStockItem } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { jobSource, outsideStorage } from './job-stock.js';
import type {
  CreateJobDto,
  JobCommand,
  JobDetailDto,
  JobPageDto,
  JobRowDto,
  JobStatus,
  JobType,
  ListJobsQuery,
  SaveJobDto,
} from './jobs.dto.js';
import { type Batch, RecipeExplosion } from './recipe-explosion.service.js';

type Amount = InstanceType<typeof Decimal>;

const customerName = { select: { name: true } } as const;

const summary = {
  id: true,
  jobNo: true,
  type: true,
  status: true,
  businessUnitId: true,
  item: stockItem,
  qty: true,
  dueDate: true,
  version: true,
  parent: { select: { id: true, jobNo: true } },
  salesOrderLine: {
    select: { order: { select: { id: true, orderNo: true, customer: customerName } } },
  },
  quotationLine: {
    select: {
      quotation: {
        select: {
          id: true,
          quotationNo: true,
          inquiry: { select: { customer: customerName } },
        },
      },
    },
  },
} as const satisfies Prisma.JobSelect;

const full = {
  ...summary,
  itemId: true,
  salesOrderLineId: true,
  quotationLineId: true,
  recipeVersionId: true,
  originJobId: true,
  reworkLotId: true,
  origin: { select: { id: true, jobNo: true } },
  reworkLot: { select: { id: true, lotNo: true } },
  reworks: { select: { id: true, jobNo: true }, orderBy: { id: 'asc' } },
  recipeVersion: {
    select: { versionNo: true, status: true, recipe: { select: { recipeNo: true } } },
  },
  businessUnit: reference,
  location: reference,
  notes: true,
  createdAt: true,
  creator: { select: { displayName: true } },
  materials: {
    select: {
      id: true,
      itemId: true,
      item: stockItem,
      qtyRequired: true,
      madeBy: { select: { id: true, jobNo: true } },
    },
    orderBy: { lineNo: 'asc' },
  },
  operations: {
    select: { name: true, workCenter: reference, machineHours: true, labourHours: true },
    orderBy: { seqNo: 'asc' },
  },
  children: {
    select: { id: true, jobNo: true, status: true, item: stockItem, qty: true },
    orderBy: { id: 'asc' },
  },
} as const satisfies Prisma.JobSelect;

type Row = Prisma.JobGetPayload<{ select: typeof summary }>;
type Full = Prisma.JobGetPayload<{ select: typeof full }>;

interface Target {
  type: JobType;
  itemId: string;
  businessUnitId: string;
  salesOrderLineId?: string;
  quotationLineId?: string;
  rework?: Rework;
}

/** Lot hasil Job asal yang dikerjakan ulang. */
interface Rework {
  originJobId: string;
  reworkLotId: string;
}

/** Job Order. Disetujui Manajer Produksi sebelum material dan produksinya dicatat (K-03). */
@Injectable()
export class JobsService implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(RecipeExplosion) private readonly recipes: RecipeExplosion,
    @Inject(ReservationService) private readonly reservations: ReservationService,
  ) {}

  onModuleInit(): void {
    this.approvals.register('JO', {
      onApproved: async (tx, ctx, { docId }) => {
        const job = await tx.job.findUniqueOrThrow({ where: { id: docId }, select: full });
        const rework = reworkOf(job);
        if (!rework) assertRecipeCurrent(job);
        await setStatus(tx, docId, 'SUBMITTED', 'APPROVED');
        // Bahan rework adalah lotnya sendiri, jadi tidak ada yang perlu dibuat dulu.
        if (!rework) await this.createChildren(tx, ctx, job);
      },
      onRejected: (tx, _, { docId }) => setStatus(tx, docId, 'SUBMITTED', 'REJECTED'),
      onWithdrawn: (tx, _, { docId }) => setStatus(tx, docId, 'SUBMITTED', 'DRAFT'),
    });
  }

  async list(tx: Tx, ctx: ActorContext, query: ListJobsQuery): Promise<JobPageDto> {
    const { search, status, type, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.JobWhereInput = {
      businessUnitId: readableBusinessUnits(ctx),
      ...(status && { status }),
      ...(type && { type }),
      ...(search && {
        OR: [
          { jobNo: contains },
          { item: { OR: [{ code: contains }, { name: contains }] } },
          { salesOrderLine: { order: { orderNo: contains } } },
          { salesOrderLine: { order: { customer: { name: contains } } } },
        ],
      }),
    };
    const rows = await tx.job.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.job.count({ where }) };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<JobDetailDto> {
    const row = await tx.job.findFirst({
      where: { id, businessUnitId: readableBusinessUnits(ctx) },
      select: full,
    });
    if (!row) throw documentNotFound();
    const planned =
      PLANNED.includes(row.status) && !row.reworkLotId && (await this.madeItems(tx, row));
    const order = row.salesOrderLine?.order;
    const quotation = row.quotationLine?.quotation;
    return {
      ...toRow(row),
      businessUnit: row.businessUnit,
      location: row.location,
      recipe: {
        id: row.recipeVersionId,
        docNo: `${row.recipeVersion.recipe.recipeNo} v${row.recipeVersion.versionNo}`,
      },
      salesOrder: order ? { id: order.id, docNo: order.orderNo } : null,
      quotation: quotation ? { id: quotation.id, docNo: quotation.quotationNo } : null,
      origin: row.origin && { id: row.origin.id, docNo: row.origin.jobNo },
      reworkLot: row.reworkLot && { id: row.reworkLot.id, docNo: row.reworkLot.lotNo },
      reworks: row.reworks.map(({ id: reworkId, jobNo }) => ({ id: reworkId, docNo: jobNo })),
      notes: row.notes,
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      materials: row.materials.map((material) => ({
        item: toStockItem(material.item),
        qtyRequired: material.qtyRequired.toFixed(),
        madeBy: material.madeBy && { id: material.madeBy.id, docNo: material.madeBy.jobNo },
        made: material.madeBy !== null || (planned && planned.has(material.itemId)),
      })),
      operations: row.operations.map((operation) => ({
        name: operation.name,
        workCenter: operation.workCenter,
        machineHours: operation.machineHours.toFixed(),
        labourHours: operation.labourHours.toFixed(),
      })),
      children: row.children.map((child) => ({
        id: child.id,
        docNo: child.jobNo,
        status: child.status as JobStatus,
        item: toStockItem(child.item),
        qty: child.qty.toFixed(),
      })),
      commands: commandsFor(ctx, row),
      decidableStepId: await this.approvals.decidableStepOf(tx, ctx, id),
      approvals: [
        ...(await this.approvals.history(tx, 'RO', id)),
        ...(await this.approvals.history(tx, 'JO', id)),
      ],
    };
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    { source, sourceLineId, itemId, ...input }: CreateJobDto,
  ): Promise<CreatedDocumentDto> {
    const target = await this.targetOf(tx, ctx, { source, sourceLineId, itemId, ...input });
    const location = await requireStaging(tx, target.businessUnitId, input.locationId);
    const batch = await this.planOf(tx, target, new Decimal(input.qty));
    const { id, jobNo } = await this.insert(tx, ctx, target, location, batch, {
      dueDate: new Date(input.dueDate),
      notes: input.notes ?? null,
      status: 'DRAFT',
    });
    await this.documents.record(tx, ctx, 'job', 'created', id, { jobNo });
    return { id, docNo: jobNo };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    { qty, dueDate, locationId, notes }: SaveJobDto,
  ): Promise<void> {
    const job = await this.lock(tx, ctx, id, version);
    assertEditable(job.status);
    if (job.salesOrderLineId) {
      await this.assertOrderOpen(tx, job.salesOrderLineId, new Decimal(qty), id);
    }
    // Nomor Job memuat kode lokasinya.
    if (locationId !== job.location.id) {
      throw invalid('LOCATION_FIXED', 'Lokasi produksi tidak bisa diganti. Buat Job baru.');
    }
    await this.replan(tx, ctx, job, new Decimal(qty));
    await tx.job.update({
      where: { id },
      data: {
        qty,
        dueDate: new Date(dueDate),
        notes: notes ?? null,
        version: { increment: 1 },
      },
    });
    await this.documents.record(tx, ctx, 'job', 'updated', id);
  }

  async submit(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const job = await this.lock(tx, ctx, id, version);
    assertEditable(job.status);
    if (job.salesOrderLineId) await this.assertOrderOpen(tx, job.salesOrderLineId, job.qty, id);
    // Kebutuhannya mengikuti recipe yang berlaku saat diajukan.
    await this.replan(tx, ctx, job, job.qty);
    await this.approvals.submit(tx, ctx, {
      docType: 'JO',
      docId: id,
      docNo: job.jobNo,
      title: `Job ${job.item.name}, ${job.qty.toFixed()} ${job.item.uom.code}`.slice(0, 200),
      businessUnitId: job.businessUnitId,
      steps: [{ role: 'PRODUCTION_MANAGER' }],
    });
    await tx.job.update({
      where: { id },
      data: { status: 'SUBMITTED', version: { increment: 1 } },
    });
  }

  withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'JO', id);
  }

  async cancel(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    reason: string,
  ): Promise<void> {
    const job = await this.lock(tx, ctx, id, version);
    if (job.parent) throw wrongStatus('Job turunan dibatalkan bersama Job induknya');
    if (!CANCELLABLE.includes(job.status)) {
      throw wrongStatus('Job ini sedang diajukan atau sudah berjalan');
    }
    const family = await descendants(tx, id);
    if (family.some(({ status }) => status !== 'APPROVED')) {
      throw wrongStatus('Ada Job turunan yang sudah berjalan');
    }
    for (const jobId of [id, ...family.map((child) => child.id)]) {
      await this.releaseMaterials(tx, jobId);
    }
    await tx.job.updateMany({
      where: { id: { in: [id, ...family.map((child) => child.id)] } },
      data: { status: 'CANCELLED', version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'job', 'cancelled', id, { reason });
  }

  /** Stok gudang dilepas. Yang sudah di staging harus dikembalikan dulu, supaya tidak tertinggal. */
  private async releaseMaterials(tx: Tx, id: string): Promise<void> {
    const held = await this.reservations.held(tx, jobSource(id));
    const { jobNo, locationId } = await tx.job.findUniqueOrThrow({ where: { id } });
    const staged = await tx.stockBalance.count({
      where: { id: { in: [...held.keys()] }, ...outsideStorage(locationId) },
    });
    if (staged > 0) {
      throw wrongStatus(`Kembalikan dulu material Job ${jobNo} dari staging ke gudang`);
    }
    await this.reservations.release(tx, jobSource(id));
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<Full> {
    await this.documents.lock(tx, 'job', id, version);
    const row = await tx.job.findUniqueOrThrow({ where: { id }, select: full });
    assertCanActIn(ctx, row.businessUnitId);
    return row;
  }

  private async targetOf(tx: Tx, ctx: ActorContext, input: CreateJobDto): Promise<Target> {
    const { source, sourceLineId, itemId } = input;
    if (source === 'SALES_ORDER') {
      if (!sourceLineId) throw invalid('SOURCE_REQUIRED', 'Pilih baris Sales Order');
      const line = await this.assertOrderOpen(tx, sourceLineId, new Decimal(input.qty));
      assertCanActIn(ctx, line.order.businessUnitId);
      return {
        // Tipe 2xx adalah jasa atas material milik customer.
        type: line.order.salesType.startsWith('2') ? 'SERVICE' : 'REGULAR',
        itemId: requireItem(line.itemId),
        businessUnitId: line.order.businessUnitId,
        salesOrderLineId: sourceLineId,
      };
    }
    if (source === 'PROOF') {
      if (!sourceLineId) throw invalid('SOURCE_REQUIRED', 'Pilih baris quotation');
      const line = await tx.quotationLine.findUnique({
        where: { id: sourceLineId },
        select: {
          quotation: {
            select: { status: true, inquiry: { select: { businessUnitId: true } } },
          },
          inquiryLine: { select: { itemId: true } },
        },
      });
      if (!line) throw documentNotFound();
      const { status, inquiry } = line.quotation;
      assertCanActIn(ctx, inquiry.businessUnitId);
      if (!['SENT', 'ACCEPTED'].includes(status)) {
        throw wrongStatus('Proof hanya dibuat dari quotation yang sudah disetujui Direktur');
      }
      return {
        type: 'PROOF',
        itemId: requireItem(line.inquiryLine.itemId),
        businessUnitId: inquiry.businessUnitId,
        quotationLineId: sourceLineId,
      };
    }
    if (source === 'REWORK') {
      if (!sourceLineId) throw invalid('SOURCE_REQUIRED', 'Pilih lot yang dikerjakan ulang');
      return this.reworkTarget(tx, ctx, sourceLineId);
    }
    if (!itemId) throw invalid('ITEM_REQUIRED', 'Pilih item yang dibuat');
    const location = await tx.location.findUnique({
      where: { id: input.locationId },
      select: { warehouse: { select: { businessUnitId: true } } },
    });
    if (!location) throw invalid('LOCATION_UNKNOWN', 'Lokasi tidak dikenal');
    const { businessUnitId } = location.warehouse;
    assertCanActIn(ctx, businessUnitId);
    return { type: source, itemId, businessUnitId };
  }

  /** Job satu baris SO tidak boleh melebihi qty-nya ditambah toleransi kirim lebih. */
  private async assertOrderOpen(tx: Tx, lineId: string, qty: Amount, exceptJobId?: string) {
    const found = await tx.salesOrderLine.findUnique({ where: { id: lineId } });
    if (!found) throw documentNotFound();
    // Terkunci, supaya dua Job bersamaan tidak memakai sisa yang sama.
    await this.documents.lock(tx, 'sales_order', found.orderId);
    const line = await tx.salesOrderLine.findUniqueOrThrow({
      where: { id: lineId },
      include: { order: true },
    });
    if (line.order.status !== 'CONFIRMED') {
      throw wrongStatus('Job hanya dibuat dari Sales Order yang sudah dikonfirmasi');
    }
    assertNotClosing(line.order);
    const { _sum } = await tx.job.aggregate({
      where: {
        salesOrderLineId: lineId,
        status: { not: 'CANCELLED' },
        ...(exceptJobId && { id: { not: exceptJobId } }),
      },
      _sum: { qty: true },
    });
    const limit = line.qty.times(line.overPct.dividedBy(100).plus(1));
    const left = limit.minus(_sum.qty ?? 0);
    if (qty.greaterThan(left)) {
      throw new ConflictException({
        code: 'JOB_EXCEEDS',
        message: `Qty melebihi sisa Sales Order, ${left.toDecimalPlaces(6).toFixed()}`,
      });
    }
    return line;
  }

  private async reworkTarget(tx: Tx, ctx: ActorContext, lotId: string): Promise<Target> {
    // Dua Job untuk lot yang sama dibuat bergantian.
    await this.documents.lock(tx, 'item_lot', lotId);
    // Bagian yang ditolak customer menjadi lot baru; pembuatnya tercatat di lot asalnya.
    const { sourceLotId } = await tx.itemLot.findUniqueOrThrow({ where: { id: lotId } });
    const made = await tx.stockLedger.findFirst({
      where: {
        lotId: sourceLotId ?? lotId,
        txnType: 'PROD_RECEIPT',
        sourceType: 'JO',
        jobId: { not: null },
      },
      select: { jobId: true, itemId: true, businessUnitId: true },
      orderBy: { id: 'asc' },
    });
    if (!made?.jobId) {
      throw invalid('LOT_NOT_PRODUCED', 'Rework hanya untuk lot hasil produksi sendiri');
    }
    assertCanActIn(ctx, made.businessUnitId);
    const open = await tx.job.findFirst({
      where: { reworkLotId: lotId, status: { notIn: ['COMPLETED', 'CLOSED', 'CANCELLED'] } },
      select: { jobNo: true },
    });
    if (open) throw wrongStatus(`Lot ini sedang dikerjakan ulang di Job ${open.jobNo}`);
    return {
      type: 'REWORK',
      itemId: made.itemId,
      businessUnitId: made.businessUnitId,
      rework: { originJobId: made.jobId, reworkLotId: lotId },
    };
  }

  /**
   * Kebutuhan dari recipe. Untuk rework, bahannya lot itu sendiri, prosesnya sama dengan Job
   * asal, dan jamnya nol karena baru diketahui saat dikerjakan.
   */
  private async planOf(
    tx: Tx,
    target: Pick<Target, 'itemId' | 'businessUnitId' | 'rework'>,
    qty: Amount,
  ): Promise<Plan> {
    const { rework, itemId, businessUnitId } = target;
    if (!rework) return (await this.recipes.explode(tx, { itemId, businessUnitId, qty }))[0];
    const lot = await tx.itemLot.findUniqueOrThrow({
      where: { id: rework.reworkLotId },
      select: {
        qualityStatus: true,
        stockBalances: {
          where: { location: { warehouse: { businessUnitId } }, ownerCustomerId: null },
          select: { qtyOnHand: true },
        },
      },
    });
    if (lot.qualityStatus !== 'REWORK') {
      throw wrongStatus('Supervisor QC belum memutuskan lot ini dikerjakan ulang');
    }
    const left = lot.stockBalances.reduce((sum, row) => sum.plus(row.qtyOnHand), new Decimal(0));
    if (qty.greaterThan(left)) {
      throw new ConflictException({
        code: 'JOB_EXCEEDS',
        message: `Qty melebihi isi lot, ${left.toFixed()}`,
      });
    }
    const { recipeVersionId, operations } = await tx.job.findUniqueOrThrow({
      where: { id: rework.originJobId },
      include: { operations: { orderBy: { seqNo: 'asc' } } },
    });
    const none = new Decimal(0);
    return {
      recipeVersionId,
      qty,
      materials: [{ itemId, qty }],
      operations: operations.map(({ name, workCenterId }) => ({
        name,
        workCenterId,
        machineHours: none,
        labourHours: none,
        subconPrice: null,
      })),
    };
  }

  private async replan(tx: Tx, ctx: ActorContext, job: Full, qty: Amount): Promise<void> {
    const rework = reworkOf(job);
    const batch = await this.planOf(tx, { ...job, ...(rework && { rework }) }, qty);
    await tx.jobMaterial.deleteMany({ where: { jobId: job.id } });
    await tx.jobOperation.deleteMany({ where: { jobId: job.id } });
    await this.writePlan(tx, ctx, job.id, batch);
    await tx.job.update({
      where: { id: job.id },
      data: { recipeVersionId: batch.recipeVersionId },
    });
  }

  /** Job turunan untuk setiap material yang dibuat sendiri, langsung disetujui (REQ-17.15). */
  private async createChildren(tx: Tx, ctx: ActorContext, job: Full): Promise<void> {
    const location = await requireStaging(tx, job.businessUnitId, job.location.id);
    for (const material of job.materials) {
      const batches = await this.recipes.explodeIfMade(tx, {
        itemId: material.itemId,
        businessUnitId: job.businessUnitId,
        qty: material.qtyRequired,
      });
      if (!batches) continue;
      const ids: string[] = [];
      for (const [index, batch] of batches.entries()) {
        const parentIndex = batches.findIndex((other) =>
          other.materials.some(({ madeBy }) => madeBy === index),
        );
        const parentJobId = index === 0 ? job.id : ids[parentIndex]!;
        const child = await this.insert(
          tx,
          ctx,
          {
            type: job.type as JobType,
            itemId: batch.itemId,
            businessUnitId: job.businessUnitId,
          },
          location,
          batch,
          { dueDate: job.dueDate, notes: null, status: 'APPROVED', parentJobId },
        );
        ids.push(child.id);
        await tx.jobMaterial.update({
          where: {
            organizationId_jobId_itemId: {
              organizationId: ctx.organizationId,
              jobId: parentJobId,
              itemId: batch.itemId,
            },
          },
          data: { madeByJobId: child.id },
        });
        await this.documents.record(tx, ctx, 'job', 'created', child.id, { parent: job.jobNo });
      }
    }
  }

  private async insert(
    tx: Tx,
    ctx: ActorContext,
    target: Target,
    location: { id: string; ioCode: string },
    batch: Plan,
    data: { dueDate: Date; notes: string | null; status: JobStatus; parentJobId?: string },
  ): Promise<{ id: string; jobNo: string }> {
    const jobNo = await this.documents.nextJobNumber(tx, ctx, location.ioCode);
    const { id } = await tx.job.create({
      data: {
        ...data,
        organizationId: ctx.organizationId,
        jobNo,
        type: target.type,
        businessUnitId: target.businessUnitId,
        locationId: location.id,
        itemId: target.itemId,
        recipeVersionId: batch.recipeVersionId,
        qty: batch.qty,
        salesOrderLineId: target.salesOrderLineId ?? null,
        quotationLineId: target.quotationLineId ?? null,
        originJobId: target.rework?.originJobId ?? null,
        reworkLotId: target.rework?.reworkLotId ?? null,
        createdBy: ctx.userId,
      },
      select: { id: true },
    });
    await this.writePlan(tx, ctx, id, batch);
    return { id, jobNo };
  }

  private async writePlan(
    tx: Tx,
    { organizationId }: ActorContext,
    jobId: string,
    batch: Plan,
  ): Promise<void> {
    await tx.jobMaterial.createMany({
      data: batch.materials.map(({ itemId, qty }, index) => ({
        organizationId,
        jobId,
        lineNo: index + 1,
        itemId,
        qtyRequired: qty,
      })),
    });
    await tx.jobOperation.createMany({
      data: batch.operations.map((operation, index) => ({
        organizationId,
        jobId,
        seqNo: (index + 1) * 10,
        name: operation.name,
        workCenterId: operation.workCenterId,
        machineHours: operation.machineHours,
        labourHours: operation.labourHours,
        subconPrice: operation.subconPrice,
      })),
    });
  }

  /** Material yang akan dibuat Job turunan bila disetujui sekarang. */
  private async madeItems(tx: Tx, job: Full): Promise<Set<string>> {
    const recipes = await tx.recipe.findMany({
      where: {
        businessUnitId: job.businessUnitId,
        itemId: { in: job.materials.map(({ itemId }) => itemId) },
        versions: { some: { status: 'APPROVED' } },
      },
      select: { itemId: true },
    });
    return new Set(recipes.map(({ itemId }) => itemId));
  }
}

/** Bagian recipe yang disimpan di Job. */
type Plan = Pick<Batch, 'recipeVersionId' | 'qty' | 'operations'> & {
  materials: { itemId: string; qty: Amount }[];
};

const reworkOf = ({ originJobId, reworkLotId }: Full): Rework | undefined =>
  originJobId && reworkLotId ? { originJobId, reworkLotId } : undefined;

const PLANNED: readonly string[] = ['DRAFT', 'SUBMITTED', 'REJECTED'];
const CANCELLABLE: readonly string[] = [...EDITABLE, 'APPROVED'];

async function setStatus(tx: Tx, id: string, from: JobStatus, to: JobStatus): Promise<void> {
  await tx.job.update({
    where: { id, status: from },
    data: { status: to, version: { increment: 1 } },
  });
}

/** Semua Job turunan, terkunci. */
const descendants = (tx: Tx, id: string) =>
  tx.$queryRaw<{ id: string; status: string }[]>`
    with recursive family as (
      select id from production.job where parent_job_id = ${id}::uuid
      union all
      select j.id from production.job j join family f on j.parent_job_id = f.id
    )
    select id, status from production.job
     where id in (select id from family) order by id for update`;

function assertRecipeCurrent(job: Full): void {
  if (job.recipeVersion.status !== 'APPROVED') {
    throw new ConflictException({
      code: 'RECIPE_CHANGED',
      message: 'Recipe Job ini sudah diganti. Tolak Job ini supaya kebutuhannya dihitung ulang.',
    });
  }
}

/** Lokasi staging aktif di BU itu, dengan kode IO untuk nomor Job. */
async function requireStaging(tx: Tx, businessUnitId: string, locationId: string) {
  const location = await tx.location.findFirst({
    where: { id: locationId, active: true, type: 'WIP_STAGING', warehouse: { businessUnitId } },
    select: { id: true, ioCode: true },
  });
  if (!location) {
    throw invalid('LOCATION_UNKNOWN', 'Pilih lokasi staging produksi yang aktif di BU ini');
  }
  if (!location.ioCode) {
    throw invalid('IO_CODE_MISSING', 'Lokasi ini belum punya kode IO untuk nomor Job');
  }
  return { id: location.id, ioCode: location.ioCode };
}

function requireItem(itemId: string | null): string {
  if (!itemId) throw invalid('ITEM_REQUIRED', 'Baris ini belum punya kode item');
  return itemId;
}

function commandsFor(ctx: ActorContext, row: Full): JobCommand[] {
  const plans =
    permissionsOf(ctx.roles).includes('job.create') && ctx.buIds.includes(row.businessUnitId);
  if (!plans || row.parent) return [];
  return [
    ...(EDITABLE.includes(row.status) ? (['update', 'submit'] as const) : []),
    ...(row.status === 'SUBMITTED' ? (['withdraw'] as const) : []),
    ...(CANCELLABLE.includes(row.status) ? (['cancel'] as const) : []),
  ];
}

function toRow(row: Row): JobRowDto {
  return {
    id: row.id,
    jobNo: row.jobNo,
    type: row.type as JobType,
    status: row.status as JobStatus,
    item: toStockItem(row.item),
    qty: row.qty.toFixed(),
    dueDate: row.dueDate.toISOString().slice(0, 10),
    customer:
      row.salesOrderLine?.order.customer.name ??
      row.quotationLine?.quotation.inquiry.customer.name ??
      null,
    parent: row.parent && { id: row.parent.id, docNo: row.parent.jobNo },
    version: row.version,
  };
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
