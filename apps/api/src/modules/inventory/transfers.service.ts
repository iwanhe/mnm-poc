import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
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
import { ReservationService } from './reservation.service.js';
import { StockPostingService } from './stock-posting.service.js';
import { reference, stockBalance, toBalance } from './stock-select.js';
import type { StockMove } from './stock.types.js';
import type {
  CreatedDocumentDto,
  CreateTransferDto,
  ListTransfersQuery,
  TransferCommand,
  TransferDestinationDto,
  TransferDetailDto,
  TransferPageDto,
  TransferPlaceDto,
  TransferRowDto,
  TransferStatus,
  TransferType,
} from './transfers.dto.js';

const place = {
  select: {
    id: true,
    code: true,
    name: true,
    type: true,
    warehouse: { select: { id: true, code: true, address: true, businessUnit: reference } },
  },
} as const;

const summary = {
  id: true,
  transferNo: true,
  type: true,
  status: true,
  needDate: true,
  createdAt: true,
  version: true,
  fromLocation: place,
  toLocation: place,
  creator: { select: { displayName: true } },
} as const satisfies Prisma.StockTransferSelect;

const full = {
  ...summary,
  notes: true,
  toBin: { select: { id: true, code: true } },
  lines: {
    select: { qty: true, balance: { select: stockBalance } },
    orderBy: { lineNo: 'asc' },
  },
} as const satisfies Prisma.StockTransferSelect;

type Row = Prisma.StockTransferGetPayload<{ select: typeof summary }>;
type Full = Prisma.StockTransferGetPayload<{ select: typeof full }>;
type Place = Row['fromLocation'];

const OPEN: readonly string[] = ['DRAFT', 'RESERVED'];

@Injectable()
export class TransfersService {
  constructor(
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(StockPostingService) private readonly stock: StockPostingService,
    @Inject(ReservationService) private readonly reservations: ReservationService,
  ) {}

  async list(tx: Tx, ctx: ActorContext, query: ListTransfersQuery): Promise<TransferPageDto> {
    const { search, status, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.StockTransferWhereInput = {
      AND: [
        readable(ctx),
        search
          ? {
              OR: [
                { transferNo: contains },
                { lines: { some: { balance: { item: { name: contains } } } } },
                { lines: { some: { balance: { item: { code: contains } } } } },
              ],
            }
          : {},
      ],
      ...(status && { status }),
    };
    const rows = await tx.stockTransfer.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.stockTransfer.count({ where }) };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<TransferDetailDto> {
    const row = await tx.stockTransfer.findFirst({
      where: { AND: [{ id }, readable(ctx)] },
      select: full,
    });
    if (!row) throw documentNotFound();
    return {
      ...toRow(row),
      toBin: row.toBin,
      notes: row.notes,
      lines: row.lines.map(({ qty, balance }) => ({
        qty: qty.toFixed(),
        balance: toBalance(balance),
      })),
      commands: commandsFor(ctx, row),
    };
  }

  /** Lokasi yang bisa menjadi tujuan, di semua BU. Bin ditulis sebagai pilihan sendiri. */
  async destinations(tx: Tx): Promise<TransferDestinationDto[]> {
    const rows = await tx.location.findMany({
      where: { active: true, type: { not: 'IN_TRANSIT' } },
      select: {
        id: true,
        code: true,
        name: true,
        binControl: true,
        bins: {
          where: { active: true },
          select: { id: true, code: true },
          orderBy: { code: 'asc' },
        },
      },
      orderBy: { code: 'asc' },
    });
    return rows.flatMap(({ id, code, name, binControl, bins }): TransferDestinationDto[] =>
      binControl
        ? bins.map((bin) => ({
            locationId: id,
            binId: bin.id,
            label: `${code} / ${bin.code} - ${name}`,
          }))
        : [{ locationId: id, binId: null, label: `${code} - ${name}` }],
    );
  }

  async create(tx: Tx, ctx: ActorContext, input: CreateTransferDto): Promise<CreatedDocumentDto> {
    const { data, lines, businessUnitId } = await this.resolve(tx, ctx, input);
    const transferNo = await this.documents.nextNumber(tx, ctx, 'TR', businessUnitId);
    const { organizationId } = ctx;
    const { id } = await tx.stockTransfer.create({
      data: { ...data, transferNo, organizationId, createdBy: ctx.userId },
      select: { id: true },
    });
    await tx.stockTransferLine.createMany({
      data: lines.map((line) => ({ ...line, organizationId, transferId: id })),
    });
    await this.documents.record(tx, ctx, 'stock_transfer', 'created', id, { transferNo });
    return { id, docNo: transferNo };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    input: CreateTransferDto,
  ): Promise<void> {
    const transfer = await this.lock(tx, ctx, id, version);
    if (transfer.status !== 'DRAFT') throw wrongStatus('Transfer hanya bisa diubah saat draft');
    const { data, lines } = await this.resolve(tx, ctx, input);
    await tx.stockTransfer.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
    await tx.stockTransferLine.deleteMany({ where: { transferId: id } });
    await tx.stockTransferLine.createMany({
      data: lines.map((line) => ({
        ...line,
        organizationId: ctx.organizationId,
        transferId: id,
      })),
    });
    await this.documents.record(tx, ctx, 'stock_transfer', 'updated', id);
  }

  async reserve(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const transfer = await this.lock(tx, ctx, id, version);
    if (transfer.status !== 'DRAFT') throw wrongStatus('Hanya draft yang bisa memesan stok');
    await this.stock.check(tx, ctx, await this.moves(tx, transfer));
    await this.reservations.reserve(
      tx,
      ctx,
      sourceOf(transfer),
      transfer.lines.map(({ balance, qty }) => ({ balanceId: balance.id, qty: qty.toFixed() })),
    );
    await this.setStatus(tx, ctx, id, 'RESERVED');
  }

  /** REQ-5.10 dan REQ-5.11. Antar gudang beralamat beda, stoknya masuk lokasi perjalanan dulu. */
  async post(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const transfer = await this.lock(tx, ctx, id, version);
    if (!OPEN.includes(transfer.status)) throw wrongStatus('Transfer ini sudah diposting');
    const reserved = transfer.status === 'RESERVED';
    await this.stock.post(tx, ctx, {
      txnDate: await today(tx),
      source: sourceOf(transfer),
      moves: await this.moves(tx, transfer),
      reserved,
    });
    if (reserved) await this.reservations.consume(tx, sourceOf(transfer));
    await this.setStatus(tx, ctx, id, needsTransit(transfer) ? 'IN_TRANSIT' : 'POSTED');
  }

  async receive(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    await this.documents.lock(tx, 'stock_transfer', id, version);
    const transfer = await tx.stockTransfer.findUniqueOrThrow({ where: { id }, select: full });
    assertCanActIn(ctx, transfer.toLocation.warehouse.businessUnit.id);
    if (transfer.status !== 'IN_TRANSIT') {
      throw wrongStatus('Hanya transfer dalam perjalanan yang bisa diterima');
    }
    const transit = await transitLocation(tx, transfer.fromLocation);
    await this.stock.post(tx, ctx, {
      txnDate: await today(tx),
      source: sourceOf(transfer),
      moves: moveLines(transfer, { from: transit, to: destinationOf(transfer) }),
    });
    await this.setStatus(tx, ctx, id, 'RECEIVED');
  }

  async cancel(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const transfer = await this.lock(tx, ctx, id, version);
    if (!OPEN.includes(transfer.status)) {
      throw wrongStatus(
        'Transfer yang sudah diposting tidak bisa dibatalkan. Buat transfer balik.',
      );
    }
    if (transfer.status === 'RESERVED') {
      await this.reservations.release(tx, sourceOf(transfer));
    }
    await this.setStatus(tx, ctx, id, 'CANCELLED');
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<Full> {
    await this.documents.lock(tx, 'stock_transfer', id, version);
    const transfer = await tx.stockTransfer.findUniqueOrThrow({ where: { id }, select: full });
    assertCanActIn(ctx, transfer.fromLocation.warehouse.businessUnit.id);
    return transfer;
  }

  private async setStatus(tx: Tx, ctx: ActorContext, id: string, status: TransferStatus) {
    await tx.stockTransfer.update({
      where: { id },
      data: { status, version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'stock_transfer', status.toLowerCase(), id);
  }

  private async moves(tx: Tx, transfer: Full): Promise<StockMove[]> {
    return moveLines(transfer, {
      to: needsTransit(transfer)
        ? await transitLocation(tx, transfer.fromLocation)
        : destinationOf(transfer),
    });
  }

  /** Memeriksa tujuan dan baris, lalu mengambil lokasi asalnya dari saldo yang dipilih. */
  private async resolve(tx: Tx, ctx: ActorContext, input: CreateTransferDto) {
    const { type, toLocationId, needDate = null, notes = null } = input;
    const toBinId = input.toBinId ?? null;
    const balances = await tx.stockBalance.findMany({
      where: { id: { in: input.lines.map((line) => line.balanceId) } },
      select: { id: true, location: place },
    });
    const from = balances[0]?.location;
    if (!from || balances.length !== input.lines.length) {
      throw invalid('LINES_INVALID', 'Ada baris yang saldonya tidak dikenal atau dipilih dua kali');
    }
    if (balances.some(({ location }) => location.id !== from.id)) {
      throw invalid('MIXED_LOCATIONS', 'Semua baris harus berasal dari lokasi yang sama');
    }
    assertCanActIn(ctx, from.warehouse.businessUnit.id);

    const to = await tx.location.findUnique({ where: { id: toLocationId }, ...place });
    if (!to || to.type === 'IN_TRANSIT') throw invalid('PLACE_UNKNOWN', 'Tujuan tidak dikenal');
    assertType(type, from, to, needDate);
    return {
      businessUnitId: from.warehouse.businessUnit.id,
      data: {
        type,
        fromLocationId: from.id,
        toLocationId,
        toBinId,
        needDate: needDate ? new Date(needDate) : null,
        notes,
      },
      lines: input.lines.map(({ balanceId, qty }, index) => ({
        lineNo: index + 1,
        balanceId,
        qty,
      })),
    };
  }
}

function assertType(type: TransferType, from: Place, to: Place, needDate: string | null): void {
  const sameWarehouse = from.warehouse.id === to.warehouse.id;
  if ((type === 'INTER_WAREHOUSE') === sameWarehouse) {
    throw invalid(
      'TRANSFER_TYPE_MISMATCH',
      sameWarehouse
        ? 'Tujuannya masih di gudang yang sama. Pilih jenis transfer lain.'
        : 'Tujuannya di gudang lain. Pilih jenis antar gudang.',
    );
  }
  // REQ-5.12.
  if (type === 'TO_PRODUCTION' && (to.type !== 'WIP_STAGING' || !needDate)) {
    throw invalid(
      'PRODUCTION_STAGING',
      'Transfer ke produksi wajib ke lokasi staging dengan tanggal kebutuhan',
    );
  }
  if (type === 'PRODUCTION_RETURN' && from.type !== 'WIP_STAGING') {
    throw invalid('PRODUCTION_STAGING', 'Pengembalian produksi harus berasal dari lokasi staging');
  }
}

/** Alamat yang kosong dianggap berbeda, supaya barang tidak tercatat tiba sebelum diterima. */
function needsTransit({ fromLocation, toLocation }: Row): boolean {
  const [from, to] = [fromLocation.warehouse, toLocation.warehouse];
  const normal = (address: string | null) => address?.trim().toLowerCase();
  return from.id !== to.id && (!from.address || normal(from.address) !== normal(to.address));
}

async function transitLocation(tx: Tx, { warehouse }: Place) {
  const location = await tx.location.findFirst({
    where: { warehouseId: warehouse.id, type: 'IN_TRANSIT', binControl: false },
    orderBy: { code: 'asc' },
  });
  if (!location) {
    throw new ConflictException({
      code: 'TRANSIT_LOCATION_MISSING',
      message: `Gudang ${warehouse.code} belum punya lokasi dalam perjalanan. Hubungi Master Data.`,
    });
  }
  return { locationId: location.id, binId: null };
}

const destinationOf = ({ toLocation, toBin }: Full) => ({
  locationId: toLocation.id,
  binId: toBin?.id ?? null,
});

function moveLines(
  { lines }: Full,
  route: { from?: { locationId: string; binId: null }; to: NonNullable<StockMove['to']> },
): StockMove[] {
  return lines.map(({ qty, balance }) => ({
    txnType: 'TRANSFER_OUT',
    itemId: balance.item.id,
    qty: qty.toFixed(),
    locationId: route.from?.locationId ?? balance.location.id,
    binId: route.from ? null : balance.bin?.id,
    lotId: balance.lot?.id,
    ownerCustomerId: balance.ownerCustomer?.id,
    to: route.to,
  }));
}

const sourceOf = ({ id, transferNo }: Row) => ({ type: 'TR', id, no: transferNo });

function readable(ctx: ActorContext): Prisma.StockTransferWhereInput {
  const businessUnitId = readableBusinessUnits(ctx);
  if (!businessUnitId) return {};
  const inUnit = { warehouse: { businessUnitId } };
  return { OR: [{ fromLocation: inUnit }, { toLocation: inUnit }] };
}

function commandsFor(ctx: ActorContext, row: Row): TransferCommand[] {
  const permissions = permissionsOf(ctx.roles);
  const actsAt = ({ warehouse }: Place) => ctx.buIds.includes(warehouse.businessUnit.id);
  if (row.status === 'IN_TRANSIT') {
    return permissions.includes('stock-transfer.receive') && actsAt(row.toLocation)
      ? ['receive']
      : [];
  }
  if (!permissions.includes('stock-transfer.create') || !actsAt(row.fromLocation)) return [];
  if (row.status === 'DRAFT') return ['update', 'reserve', 'post', 'cancel'];
  return row.status === 'RESERVED' ? ['post', 'cancel'] : [];
}

const toPlace = ({ id, code, name, warehouse }: Place): TransferPlaceDto => ({
  id,
  code,
  name,
  businessUnit: warehouse.businessUnit,
});

function toRow(row: Row): TransferRowDto {
  const [from, to] = [toPlace(row.fromLocation), toPlace(row.toLocation)];
  return {
    id: row.id,
    transferNo: row.transferNo,
    type: row.type as TransferType,
    status: row.status as TransferStatus,
    from,
    to,
    crossBusinessUnit: from.businessUnit.id !== to.businessUnit.id,
    needDate: row.needDate?.toISOString().slice(0, 10) ?? null,
    createdBy: row.creator.displayName,
    createdAt: row.createdAt,
    version: row.version,
  };
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
