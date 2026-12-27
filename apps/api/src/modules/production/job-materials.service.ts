import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { type Permission, permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import {
  documentNotFound,
  DocumentsService,
  today,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { ReservationService } from '../inventory/reservation.service.js';
import { StockPostingService } from '../inventory/stock-posting.service.js';
import { stockItem, toStockItem } from '../inventory/stock-select.js';
import type { StockMove } from '../inventory/stock.types.js';
import type {
  HeldLineInput,
  JobIssueDto,
  JobMaterialsDto,
  MaterialCommand,
  MaterialNeedDto,
} from './job-materials.dto.js';
import {
  customerOf,
  type HeldBalance,
  heldBalance,
  jobSource,
  NOT_FOR_USE,
  RUNNING,
} from './job-stock.js';
import { additionRow, toAdditionRow } from './material-additions.service.js';

type Amount = InstanceType<typeof Decimal>;

const ZERO = new Decimal(0);

const job = {
  id: true,
  jobNo: true,
  type: true,
  status: true,
  version: true,
  businessUnitId: true,
  locationId: true,
  itemId: true,
  reworkLotId: true,
  location: { select: { warehouseId: true } },
  materials: {
    select: {
      itemId: true,
      item: stockItem,
      qtyRequired: true,
      madeBy: { select: { id: true, jobNo: true } },
    },
    orderBy: { lineNo: 'asc' },
  },
} as const satisfies Prisma.JobSelect;

type Job = Prisma.JobGetPayload<{ select: typeof job }>;

interface Held {
  balance: HeldBalance;
  qty: Amount;
}

/**
 * Material Job: dipesan di gudang, dipindah ke staging, lalu dipakai. Yang dipesan ditambah yang
 * dipakai tidak pernah melebihi kebutuhan, jadi kelebihannya selalu lewat permintaan tambahan.
 */
@Injectable()
export class JobMaterials {
  constructor(
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(ReservationService) private readonly reservations: ReservationService,
    @Inject(StockPostingService) private readonly stock: StockPostingService,
  ) {}

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<JobMaterialsDto> {
    const row = await tx.job.findFirst({
      where: { id, businessUnitId: readableBusinessUnits(ctx) },
      select: job,
    });
    if (!row) throw documentNotFound();
    const held = await this.heldBy(tx, id);
    const issues = await issuesOf(tx, id);
    const requisitions = await tx.purchaseRequisition.findMany({
      where: { jobId: id, status: { notIn: ['REJECTED', 'CLOSED'] } },
      select: { id: true, prNo: true, lines: { select: { itemId: true, qty: true } } },
      orderBy: { id: 'asc' },
    });
    const requested = totals(requisitions.flatMap(({ lines }) => lines));
    const additions = await tx.materialAddition.findMany({
      where: { jobId: id },
      select: additionRow,
      orderBy: { id: 'desc' },
    });
    return {
      version: row.version,
      warehouseId: row.location.warehouseId,
      needs: needsOf(row, held, issues).map((need) => ({
        ...need,
        qtyRequested: (requested.get(need.item.id) ?? ZERO).toFixed(),
      })),
      held: held.map(({ balance, qty }) => ({
        balanceId: balance.id,
        item: toStockItem(balance.item),
        location: placeOf(balance),
        binCode: balance.bin?.code ?? null,
        lotNo: balance.lot?.lotNo ?? null,
        owner: balance.ownerCustomer?.name ?? null,
        qty: qty.toFixed(),
        staged: isOut(balance, row),
      })),
      issues,
      additions: additions.map(toAdditionRow),
      requisitions: requisitions.map((pr) => ({ id: pr.id, docNo: pr.prNo })),
      commands: commandsFor(ctx, row),
    };
  }

  /** Memesan stok bebas untuk semua kekurangan, dari lot yang paling lama (FIFO). */
  async reserve(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    const needs = needsOf(row, await this.heldBy(tx, id), await issuesOf(tx, id));
    const customerId = row.type === 'SERVICE' ? await customerOf(tx, id) : null;
    const lines: { balanceId: string; qty: string }[] = [];
    for (const { item, qtyShort } of needs) {
      let left = new Decimal(qtyShort);
      for (const free of await freeStock(tx, row, item.id, customerId)) {
        if (left.lessThanOrEqualTo(0)) break;
        const qty = Decimal.min(left, free.qty);
        lines.push({ balanceId: free.id, qty: qty.toFixed() });
        left = left.minus(qty);
      }
    }
    if (lines.length === 0) {
      throw new ConflictException({
        code: 'NOTHING_TO_RESERVE',
        message: 'Tidak ada stok bebas yang lolos QC untuk kekurangan Job ini',
      });
    }
    await this.reservations.reserve(tx, ctx, jobSource(id), lines);
    await this.finish(tx, ctx, row, 'materials_reserved');
  }

  async release(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    lines: HeldLineInput[],
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    const picked = await this.pick(tx, row, lines, 'WAREHOUSE');
    await this.reservations.take(tx, jobSource(id), taken(picked), 'RELEASED');
    await this.finish(tx, ctx, row, 'materials_released');
  }

  /** Gudang memindahkan yang dipesan ke staging atau ke vendor. Pesanannya ikut pindah. */
  async stage(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    { lines, toLocationId }: { lines: HeldLineInput[]; toLocationId: string | null },
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    const picked = await this.pick(tx, row, lines, 'WAREHOUSE');
    const locationId = toLocationId ?? row.locationId;
    if (locationId !== row.locationId) {
      const vendor = await tx.location.count({
        where: { id: locationId, type: 'SUBCON', warehouseId: row.location.warehouseId },
      });
      if (vendor === 0) {
        throw new BadRequestException({
          code: 'PLACE_UNKNOWN',
          message: 'Tujuannya staging Job ini, atau lokasi vendor di gudang yang sama',
        });
      }
    }
    await this.transfer(tx, ctx, row, picked, { locationId });
    await this.reservations.reserve(
      tx,
      ctx,
      jobSource(id),
      await arrivedLines(tx, locationId, picked),
    );
    await this.finish(tx, ctx, row, 'materials_staged');
  }

  /** Material yang tidak jadi dipakai kembali ke gudang dan bebas dipakai dokumen lain. */
  async unstage(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    input: { lines: HeldLineInput[]; toLocationId: string; toBinId: string | null },
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    const picked = await this.pick(tx, row, input.lines, 'STAGING');
    const to = await tx.location.findFirst({
      where: {
        id: input.toLocationId,
        warehouseId: row.location.warehouseId,
        type: { notIn: [...NOT_FOR_USE, 'WIP_STAGING'] },
      },
    });
    if (!to) {
      throw new BadRequestException({
        code: 'PLACE_UNKNOWN',
        message: 'Pilih lokasi penyimpanan di gudang yang sama',
      });
    }
    await this.transfer(tx, ctx, row, picked, { locationId: to.id, binId: input.toBinId });
    await this.finish(tx, ctx, row, 'materials_unstaged');
  }

  /** Memakai material dari staging. Nilainya masuk barang dalam proses Job ini. */
  async issue(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    lines: HeldLineInput[],
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    const picked = await this.pick(tx, row, lines, 'STAGING');
    await this.stock.post(tx, ctx, {
      txnDate: await today(tx),
      source: { ...jobSource(id), no: row.jobNo },
      moves: picked.map((held) => ({ ...moveOf(held, row), txnType: 'ISSUE', jobId: id })),
      reserved: true,
    });
    await this.reservations.take(tx, jobSource(id), taken(picked), 'CONSUMED');
    await this.finish(tx, ctx, row, 'materials_issued', 'IN_PROGRESS');
  }

  /** Mengembalikan material yang tidak terpakai ke staging, dengan nilai saat keluar. */
  async returnIssue(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    { ledgerId, qty }: { ledgerId: string; qty: string },
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    const original = await tx.stockLedger.findFirst({
      where: { id: ledgerId, jobId: id, txnType: 'ISSUE' },
    });
    if (!original) throw documentNotFound();
    await this.stock.reverse(tx, ctx, {
      txnDate: await today(tx),
      source: { ...jobSource(id), no: row.jobNo },
      entries: [{ ledgerId, qty }],
    });
    const { itemId, locationId, binId, lotId, ownerCustomerId } = original;
    const balance = await tx.stockBalance.findFirstOrThrow({
      where: { itemId, locationId, binId, lotId, ownerCustomerId },
    });
    await this.reservations.reserve(tx, ctx, jobSource(id), [{ balanceId: balance.id, qty }]);
    await this.finish(tx, ctx, row, 'materials_returned');
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<Job> {
    await this.documents.lock(tx, 'job', id, version);
    const row = await tx.job.findUniqueOrThrow({ where: { id }, select: job });
    assertCanActIn(ctx, row.businessUnitId);
    if (!RUNNING.includes(row.status)) {
      throw wrongStatus('Material hanya untuk Job yang sudah disetujui dan belum selesai');
    }
    return row;
  }

  private async finish(
    tx: Tx,
    ctx: ActorContext,
    { id }: Job,
    change: string,
    status?: 'IN_PROGRESS',
  ): Promise<void> {
    await tx.job.update({
      where: { id },
      data: { ...(status && { status }), version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'job', change, id);
  }

  private async heldBy(tx: Tx, id: string): Promise<Held[]> {
    const held = await this.reservations.held(tx, jobSource(id));
    const balances = await tx.stockBalance.findMany({
      where: { id: { in: [...held.keys()] } },
      select: heldBalance,
      orderBy: { id: 'asc' },
    });
    return balances.map((balance) => ({ balance, qty: held.get(balance.id)! }));
  }

  /** Baris yang dipilih, dipastikan dipesan Job ini, di tempat yang sesuai, dan cukup. */
  private async pick(
    tx: Tx,
    row: Job,
    lines: HeldLineInput[],
    place: 'WAREHOUSE' | 'STAGING',
  ): Promise<Held[]> {
    if (new Set(lines.map(({ balanceId }) => balanceId)).size !== lines.length) {
      throw new BadRequestException({
        code: 'LINES_INVALID',
        message: 'Ada stok yang dipilih dua kali',
      });
    }
    const held = new Map((await this.heldBy(tx, row.id)).map((line) => [line.balance.id, line]));
    return lines.map((line) => {
      const found = held.get(line.balanceId);
      const qty = new Decimal(line.qty);
      if (!found || isOut(found.balance, row) !== (place === 'STAGING')) {
        throw new ConflictException({
          code: 'NOT_HELD',
          message:
            place === 'STAGING'
              ? 'Hanya material Job ini yang sudah di staging yang bisa dipilih'
              : 'Hanya stok gudang yang dipesan Job ini yang bisa dipilih',
        });
      }
      if (qty.greaterThan(found.qty)) {
        throw new ConflictException({
          code: 'RESERVATION_EXCEEDS',
          message: `Qty ${found.balance.item.name} melebihi yang dipesan, ${found.qty.toFixed()}`,
        });
      }
      return { balance: found.balance, qty };
    });
  }

  private async transfer(
    tx: Tx,
    ctx: ActorContext,
    row: Job,
    picked: Held[],
    to: { locationId: string; binId?: string | null },
  ): Promise<void> {
    const { id, jobNo } = row;
    await this.stock.post(tx, ctx, {
      txnDate: await today(tx),
      source: { ...jobSource(id), no: jobNo },
      moves: picked.map((held) => ({ ...moveOf(held, row), txnType: 'TRANSFER_OUT', to })),
      reserved: true,
    });
    await this.reservations.take(tx, jobSource(id), taken(picked), 'CONSUMED');
  }
}

const isOut = ({ locationId, location }: HeldBalance, row: Job): boolean =>
  locationId === row.locationId || location.type === 'SUBCON';

const placeOf = ({ location: { id, code, name } }: HeldBalance) => ({ id, code, name });

const moveOf = ({ balance, qty }: Held, row: Job): Omit<StockMove, 'txnType'> => ({
  // Hanya lot Job rework ini yang boleh bergerak sebelum lolos QC.
  ...(balance.lotId && balance.lotId === row.reworkLotId && { alsoStatuses: ['REWORK'] }),
  itemId: balance.itemId,
  locationId: balance.locationId,
  binId: balance.binId,
  lotId: balance.lotId,
  ownerCustomerId: balance.ownerCustomerId,
  qty: qty.toFixed(),
});

const taken = (picked: Held[]) =>
  picked.map(({ balance, qty }) => ({ balanceId: balance.id, qty }));

/** Saldo tujuan tempat setiap baris tiba. Dua bin asal bisa menjadi satu saldo. */
async function arrivedLines(tx: Tx, locationId: string, picked: Held[]) {
  const arrived = new Map<string, Amount>();
  for (const { balance, qty } of picked) {
    const { itemId, lotId, ownerCustomerId } = balance;
    const { id } = await tx.stockBalance.findFirstOrThrow({
      where: { itemId, locationId, binId: null, lotId, ownerCustomerId },
      select: { id: true },
    });
    arrived.set(id, qty.plus(arrived.get(id) ?? 0));
  }
  return [...arrived].map(([balanceId, qty]) => ({ balanceId, qty: qty.toFixed() }));
}

/**
 * Stok yang boleh dipakai Job ini, dari yang paling lama. Untuk jasa, material customernya lebih
 * dulu; material customer lain tidak pernah terpilih. Job rework memakai lot yang diputuskan QC untuk
 * dikerjakan ulang, juga bila lotnya ada di lokasi penahanan.
 */
const freeStock = (tx: Tx, row: Job, itemId: string, customerId: string | null) =>
  tx.$queryRaw<{ id: string; qty: Amount }[]>`
    select b.id, b.qty_on_hand - b.qty_reserved as qty
      from inventory.stock_balance b
      join mdm.location l on l.id = b.location_id
      left join inventory.item_lot t on t.id = b.lot_id
     where b.item_id = ${itemId}::uuid and l.warehouse_id = ${row.location.warehouseId}::uuid
       and l.active
       and (l.type <> all(${NOT_FOR_USE}) or (l.type = 'HOLD' and t.id = ${row.reworkLotId}::uuid))
       and (l.type <> 'WIP_STAGING' or l.id = ${row.locationId}::uuid)
       and b.qty_on_hand > b.qty_reserved
       and case when ${row.reworkLotId}::uuid is not null and b.item_id = ${row.itemId}::uuid
                then t.id = ${row.reworkLotId}::uuid and t.quality_status = 'REWORK'
                else t.id is null or t.quality_status = 'PASS' end
       and (b.owner_customer_id is null or b.owner_customer_id = ${customerId}::uuid)
     order by b.owner_customer_id nulls last, t.created_at nulls first, b.id`;

async function issuesOf(tx: Tx, jobId: string): Promise<JobIssueDto[]> {
  const rows = await tx.stockLedger.findMany({
    where: { jobId, txnType: 'ISSUE' },
    select: {
      id: true,
      txnNo: true,
      txnDate: true,
      item: stockItem,
      lot: { select: { lotNo: true } },
      qty: true,
      creator: { select: { displayName: true } },
      reversals: { select: { qty: true } },
    },
    orderBy: { id: 'desc' },
  });
  return rows.map((row) => {
    const qty = row.qty.abs();
    const returned = row.reversals.reduce((total, line) => total.plus(line.qty), ZERO);
    return {
      ledgerId: row.id,
      txnNo: row.txnNo,
      txnDate: row.txnDate.toISOString().slice(0, 10),
      item: toStockItem(row.item),
      lotNo: row.lot?.lotNo ?? null,
      qty: qty.toFixed(),
      qtyLeft: qty.minus(returned).toFixed(),
      createdBy: row.creator.displayName,
    };
  });
}

function needsOf(
  row: Job,
  held: Held[],
  issues: JobIssueDto[],
): Omit<MaterialNeedDto, 'qtyRequested'>[] {
  const at = (staged: boolean) =>
    totals(
      held
        .filter(({ balance }) => isOut(balance, row) === staged)
        .map(({ balance, qty }) => ({ itemId: balance.itemId, qty })),
    );
  const [reserved, staged] = [at(false), at(true)];
  const issued = totals(
    issues.map(({ item, qtyLeft }) => ({ itemId: item.id, qty: new Decimal(qtyLeft) })),
  );
  return row.materials.map(({ itemId, item, qtyRequired, madeBy }) => {
    const parts = [reserved, staged, issued].map((map) => map.get(itemId) ?? ZERO);
    const covered = parts.reduce((total, qty) => total.plus(qty), ZERO);
    return {
      item: toStockItem(item),
      qtyRequired: qtyRequired.toFixed(),
      qtyReserved: parts[0]!.toFixed(),
      qtyStaged: parts[1]!.toFixed(),
      qtyIssued: parts[2]!.toFixed(),
      qtyShort: Decimal.max(qtyRequired.minus(covered), 0).toFixed(),
      madeBy: madeBy && { id: madeBy.id, docNo: madeBy.jobNo },
    };
  });
}

function totals(lines: { itemId: string; qty: Amount }[]): Map<string, Amount> {
  const result = new Map<string, Amount>();
  for (const { itemId, qty } of lines) result.set(itemId, qty.plus(result.get(itemId) ?? 0));
  return result;
}

const COMMAND_PERMISSIONS: Record<MaterialCommand, Permission> = {
  reserve: 'job-material.reserve',
  stage: 'job-material.stage',
  issue: 'job-material.issue',
  add: 'material-addition.create',
  request: 'purchase-requisition.create',
};

function commandsFor(ctx: ActorContext, { status, businessUnitId }: Job): MaterialCommand[] {
  if (!RUNNING.includes(status) || !ctx.buIds.includes(businessUnitId)) return [];
  const permissions = permissionsOf(ctx.roles);
  return (Object.keys(COMMAND_PERMISSIONS) as MaterialCommand[]).filter((command) =>
    permissions.includes(COMMAND_PERMISSIONS[command]),
  );
}
