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
import {
  documentNotFound,
  DocumentsService,
  today,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { StockPostingService } from './stock-posting.service.js';
import { reference, stockBalance, toBalance } from './stock-select.js';
import { isValued, type StockMove, UNCOUNTED_LOCATIONS } from './stock.types.js';
import type {
  CreateStockCountDto,
  EnterCountDto,
  ListStockCountsQuery,
  StockCountCommand,
  StockCountDetailDto,
  StockCountPageDto,
  StockCountRowDto,
  StockCountStatus,
} from './stock-counts.dto.js';
import type { CreatedDocumentDto } from './transfers.dto.js';

const summary = {
  id: true,
  countNo: true,
  status: true,
  month: true,
  baNo: true,
  version: true,
  warehouse: { select: { id: true, code: true, name: true, businessUnitId: true } },
  location: reference,
  creator: { select: { displayName: true } },
} as const satisfies Prisma.StockCountSelect;

const lines = {
  select: {
    id: true,
    tagNo: true,
    systemQty: true,
    countedQty: true,
    varianceNote: true,
    balance: {
      select: {
        ...stockBalance,
        itemId: true,
        location: { select: { ...stockBalance.location.select, type: true } },
      },
    },
  },
  orderBy: { tagNo: 'asc' },
} as const;

type Row = Prisma.StockCountGetPayload<{ select: typeof summary }>;

const COUNTABLE: readonly string[] = ['COUNTING', 'REJECTED'];
const CANCELLABLE: readonly string[] = ['DRAFT', 'COUNTING', 'REJECTED'];

/** Selama COUNTING sampai POSTED, stok di lokasinya dibekukan `StockPostingService`. */
@Injectable()
export class StockCountsService implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(StockPostingService) private readonly stock: StockPostingService,
  ) {}

  onModuleInit(): void {
    this.approvals.register('SC', {
      // REQ-5.26: persetujuan langsung memposting selisihnya.
      onApproved: async (tx, ctx, { docId, docNo }) => {
        await this.postVariance(tx, ctx, docId, docNo);
        await this.setStatus(tx, ctx, docId, 'POSTED');
      },
      onRejected: (tx, ctx, { docId }) => this.setStatus(tx, ctx, docId, 'REJECTED'),
      onWithdrawn: (tx, ctx, { docId }) => this.setStatus(tx, ctx, docId, 'COUNTING'),
    });
  }

  async list(tx: Tx, ctx: ActorContext, query: ListStockCountsQuery): Promise<StockCountPageDto> {
    const { search, status, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.StockCountWhereInput = {
      warehouse: { businessUnitId: readableBusinessUnits(ctx) },
      ...(status && { status }),
      ...(search && {
        OR: [{ countNo: contains }, { warehouse: { name: contains } }, { baNo: contains }],
      }),
    };
    const rows = await tx.stockCount.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.stockCount.count({ where }) };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<StockCountDetailDto> {
    const row = await tx.stockCount.findFirst({
      where: { id, warehouse: { businessUnitId: readableBusinessUnits(ctx) } },
      select: { ...summary, snapshotAt: true, lines },
    });
    if (!row) throw documentNotFound();
    const averages = permissionsOf(ctx.roles).includes('stock-value.read')
      ? await averagesOf(
          tx,
          row.warehouse.businessUnitId,
          row.lines.map((line) => line.balance.itemId),
        )
      : undefined;
    return {
      ...toRow(row),
      snapshotAt: row.snapshotAt,
      lines: row.lines.map(({ balance, systemQty, countedQty, ...line }) => {
        const variance = countedQty?.minus(systemQty);
        const valued = isValued(balance.location.type, balance.ownerCustomer?.id ?? null);
        const average = valued ? averages?.get(balance.itemId) : undefined;
        return {
          ...line,
          balance: toBalance(balance),
          systemQty: systemQty.toFixed(),
          countedQty: countedQty?.toFixed() ?? null,
          varianceQty: variance?.toFixed() ?? null,
          varianceValue: (variance && average?.times(variance).toFixed(2)) ?? null,
        };
      }),
      commands: commandsFor(ctx, row),
      decidableStepId: await this.approvals.decidableStepOf(tx, ctx, id),
      approvals: await this.approvals.history(tx, 'SC', id),
    };
  }

  async create(tx: Tx, ctx: ActorContext, input: CreateStockCountDto): Promise<CreatedDocumentDto> {
    const warehouse = await tx.warehouse.findUnique({ where: { id: input.warehouseId } });
    if (!warehouse?.active)
      throw invalid('WAREHOUSE_UNKNOWN', 'Gudang tidak dikenal atau nonaktif');
    assertCanActIn(ctx, warehouse.businessUnitId);
    const locationId = input.locationId ?? null;
    if (
      locationId &&
      !(await tx.location.count({
        where: {
          id: locationId,
          warehouseId: warehouse.id,
          active: true,
          type: { notIn: UNCOUNTED_LOCATIONS },
        },
      }))
    ) {
      throw invalid('PLACE_UNKNOWN', 'Lokasi ini bukan lokasi yang bisa diopname di gudang itu');
    }
    const countNo = await this.documents.nextNumber(tx, ctx, 'SC', warehouse.businessUnitId);
    const [created] = await tx.stockCount.createManyAndReturn({
      data: {
        organizationId: ctx.organizationId,
        countNo,
        month: new Date(`${input.month}-01`),
        warehouseId: warehouse.id,
        locationId,
        createdBy: ctx.userId,
      },
      select: { id: true },
      skipDuplicates: true,
    });
    if (!created) {
      throw new ConflictException({
        code: 'COUNT_EXISTS',
        message: 'Gudang ini sudah punya opname untuk bulan itu',
      });
    }
    await this.documents.record(tx, ctx, 'stock_count', 'created', created.id, { countNo });
    return { id: created.id, docNo: countNo };
  }

  /** REQ-5.23. Menyalin saldo sistem dan membekukan lokasinya. */
  async snapshot(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const count = await this.lock(tx, ctx, id, version);
    if (count.status !== 'DRAFT') throw wrongStatus('Snapshot sudah diambil');
    const { warehouse, location } = count;
    // Menunggu posting yang sedang berjalan di lokasi ini, lalu menahan yang berikutnya.
    const locations = await tx.$queryRaw<{ id: string }[]>`
      select id from mdm.location
       where warehouse_id = ${warehouse.id}::uuid
         and (id = ${location?.id ?? null}::uuid
              or ${location === null} and type <> all(${UNCOUNTED_LOCATIONS}::text[]))
       order by id for update`;
    const balances = await tx.stockBalance.findMany({
      where: { locationId: { in: locations.map((row) => row.id) }, qtyOnHand: { gt: 0 } },
      select: { id: true, qtyOnHand: true },
      orderBy: [
        { location: { code: 'asc' } },
        { bin: { code: 'asc' } },
        { item: { code: 'asc' } },
        { id: 'asc' },
      ],
    });
    if (balances.length === 0) {
      throw new ConflictException({
        code: 'NOTHING_TO_COUNT',
        message: 'Tidak ada stok untuk dihitung di gudang atau lokasi ini',
      });
    }
    await tx.stockCountLine.createMany({
      data: balances.map((balance, index) => ({
        organizationId: ctx.organizationId,
        countId: id,
        tagNo: `${count.countNo}-${String(index + 1).padStart(4, '0')}`,
        balanceId: balance.id,
        systemQty: balance.qtyOnHand,
      })),
    });
    await tx.stockCount.update({ where: { id }, data: { snapshotAt: new Date() } });
    await this.setStatus(tx, ctx, id, 'COUNTING');
  }

  async enter(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, baNo, lines: counted }: EnterCountDto,
  ): Promise<void> {
    const count = await this.lock(tx, ctx, id, version);
    if (!COUNTABLE.includes(count.status)) {
      throw wrongStatus('Hasil hitung hanya bisa diisi setelah snapshot dan sebelum diajukan');
    }
    for (const { lineId, countedQty, varianceNote } of counted) {
      const { count: found } = await tx.stockCountLine.updateMany({
        where: { id: lineId, countId: id },
        data: { countedQty: countedQty ?? null, varianceNote: varianceNote ?? null },
      });
      if (found === 0) throw invalid('LINE_UNKNOWN', 'Ada baris yang bukan bagian dari opname ini');
    }
    await tx.stockCount.update({
      where: { id },
      data: { baNo: baNo ?? null, version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'stock_count', 'counted', id, { lines: counted.length });
  }

  /** REQ-5.24 dan REQ-5.25. */
  async submit(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const count = await this.lock(tx, ctx, id, version);
    if (!COUNTABLE.includes(count.status)) {
      throw wrongStatus('Opname hanya bisa diajukan setelah dihitung');
    }
    const missing = await tx.stockCountLine.count({ where: { countId: id, countedQty: null } });
    if (missing > 0 || !count.baNo) {
      throw new ConflictException({
        code: 'COUNT_INCOMPLETE',
        message: `Lengkapi hasil hitung (${missing} baris belum) dan nomor berita acara`,
      });
    }
    await this.approvals.submit(tx, ctx, {
      docType: 'SC',
      docId: id,
      docNo: count.countNo,
      title: `Opname ${count.warehouse.name} ${count.month.toISOString().slice(0, 7)}`,
      businessUnitId: count.warehouse.businessUnitId,
      steps: [{ role: 'FINANCE' }],
    });
    await this.setStatus(tx, ctx, id, 'SUBMITTED');
  }

  withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'SC', id);
  }

  async cancel(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const count = await this.lock(tx, ctx, id, version);
    if (!CANCELLABLE.includes(count.status)) {
      throw wrongStatus('Opname yang sedang diajukan atau sudah diposting tidak bisa dibatalkan');
    }
    await this.setStatus(tx, ctx, id, 'CANCELLED');
  }

  private async postVariance(tx: Tx, ctx: ActorContext, id: string, no: string): Promise<void> {
    const rows = await tx.stockCountLine.findMany({
      where: { countId: id },
      select: { countedQty: true, systemQty: true, balance: true },
      orderBy: { tagNo: 'asc' },
    });
    const moves = rows.flatMap(({ countedQty, systemQty, balance }): StockMove[] => {
      const variance = countedQty!.minus(systemQty);
      if (variance.isZero()) return [];
      return [
        {
          txnType: variance.isPositive() ? 'COUNT_ADJ_IN' : 'COUNT_ADJ_OUT',
          itemId: balance.itemId,
          qty: variance.abs().toFixed(),
          locationId: balance.locationId,
          binId: balance.binId,
          lotId: balance.lotId,
          ownerCustomerId: balance.ownerCustomerId,
        },
      ];
    });
    if (moves.length === 0) return;
    await this.stock.post(tx, ctx, {
      txnDate: await today(tx),
      source: { type: 'SC', id, no },
      moves,
    });
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<Row> {
    await this.documents.lock(tx, 'stock_count', id, version);
    const count = await tx.stockCount.findUniqueOrThrow({ where: { id }, select: summary });
    assertCanActIn(ctx, count.warehouse.businessUnitId);
    return count;
  }

  private async setStatus(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    status: StockCountStatus,
  ): Promise<void> {
    await tx.stockCount.update({
      where: { id },
      data: { status, version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'stock_count', status.toLowerCase(), id);
  }
}

async function averagesOf(tx: Tx, businessUnitId: string, itemIds: string[]) {
  const rows = await tx.itemValuation.findMany({
    where: { businessUnitId, itemId: { in: itemIds }, qty: { gt: 0 } },
  });
  return new Map(rows.map((row) => [row.itemId, row.totalValue.dividedBy(row.qty)]));
}

function commandsFor(ctx: ActorContext, row: Row): StockCountCommand[] {
  const permissions = permissionsOf(ctx.roles);
  if (!ctx.buIds.includes(row.warehouse.businessUnitId)) return [];
  const counts = permissions.includes('stock-count.enter');
  return [
    ...(permissions.includes('stock-count.snapshot') && row.status === 'DRAFT'
      ? (['snapshot'] as const)
      : []),
    ...(counts && COUNTABLE.includes(row.status) ? (['enter', 'submit'] as const) : []),
    ...(counts && row.status === 'SUBMITTED' ? (['withdraw'] as const) : []),
    ...(permissions.includes('stock-count.plan') && CANCELLABLE.includes(row.status)
      ? (['cancel'] as const)
      : []),
  ];
}

function toRow(row: Row): StockCountRowDto {
  const { id, code, name } = row.warehouse;
  return {
    id: row.id,
    countNo: row.countNo,
    status: row.status as StockCountStatus,
    month: row.month.toISOString().slice(0, 10),
    warehouse: { id, code, name },
    location: row.location,
    baNo: row.baNo,
    createdBy: row.creator.displayName,
    version: row.version,
  };
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
