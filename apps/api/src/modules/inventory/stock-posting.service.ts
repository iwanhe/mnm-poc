import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal, sql } from '../../platform/db/sql.js';
import { documentNotFound, today } from '../../platform/documents/documents.service.js';
import { NumberingService } from '../../platform/numbering/numbering.service.js';
import type { PostingPurpose } from '../finance/finance.dto.js';
import { type JournalLineInput, JournalService } from '../finance/journal.service.js';
import { PostingRules } from '../finance/posting-rules.service.js';
import { assertMoveAllowed, INBOUND, type PlaceFacts } from './stock-rules.js';
import {
  isValued,
  type PostedStock,
  type StockMove,
  type StockPosting,
  type StockRevaluation,
  type StockSource,
  type StockTxnType,
  UNCOUNTED_LOCATIONS,
} from './stock.types.js';

type Decimal = Prisma.Decimal;

/** Satu baris ledger yang akan ditulis. */
interface Leg {
  txnType: StockTxnType;
  itemId: string;
  itemCategoryId: string;
  businessUnitId: string;
  warehouseId: string;
  locationId: string;
  binId: string | null;
  lotId: string | null;
  ownerCustomerId: string | null;
  /** Bertanda: positif masuk, negatif keluar. */
  qty: Decimal;
  valued: boolean;
  /** Harga satuan barang masuk; kosong berarti rata-rata saat ini. */
  unitCost: Decimal | null;
  /** Untuk sisi masuk transfer: nilainya sama dengan sisi keluarnya. */
  pair?: Leg;
  /** Untuk transaksi balik: nilai asal, dan akun lawan yang dulu dipakai. */
  reversal?: { ledgerId: string; value: Decimal; contraAccountId: string | null };
  /** Koreksi nilai yang diminta, bertanda. Qty-nya nol. */
  adjustment?: Decimal;
  reasonCodeId: string | null;
  departmentId: string | null;
  /** Job yang menanggung biayanya, atau yang menghasilkan barangnya. */
  jobId: string | null;
  /** Pekerjaan proyek yang menanggung biayanya. */
  wbsId: string | null;
  reference: string | null;
  /** Perubahan nilai persediaan, diisi saat dihitung. */
  value: Decimal;
  contraAccountId: string | null;
}

export interface StockReversal {
  txnDate: string;
  source?: StockSource;
  reference?: string | null;
  /** Tanpa `qty`, seluruh sisa transaksinya dibalik. */
  entries: { ledgerId: string; qty?: string }[];
}

/** Akun lawan setiap jenis transaksi. Transfer dan konversi tidak punya akun lawan. */
const CONTRA: Partial<Record<StockTxnType, PostingPurpose>> = {
  RECEIPT: 'RECEIPT',
  PROD_RECEIPT: 'WIP',
  ISSUE: 'ISSUE',
  RETURN: 'ISSUE',
  MISC_IN: 'MISC_IN',
  MISC_OUT: 'MISC_OUT',
  DELIVERY: 'COGS',
  COUNT_ADJ_IN: 'COUNT_ADJ_IN',
  COUNT_ADJ_OUT: 'COUNT_ADJ_OUT',
  // Tanpa Job, koreksi nilai datang dari selisih faktur vendor.
  COST_ADJ: 'RECEIPT',
};

const LABELS: Record<StockTxnType, string> = {
  RECEIPT: 'Penerimaan',
  PROD_RECEIPT: 'Hasil produksi',
  ISSUE: 'Pemakaian barang',
  RETURN: 'Pengembalian barang',
  MISC_IN: 'Barang masuk',
  MISC_OUT: 'Barang keluar',
  DELIVERY: 'Barang diterima customer',
  TRANSFER_OUT: 'Transfer',
  TRANSFER_IN: 'Transfer',
  CONV_OUT: 'Konversi',
  CONV_IN: 'Konversi',
  COUNT_ADJ_IN: 'Selisih opname',
  COUNT_ADJ_OUT: 'Selisih opname',
  COST_ADJ: 'Koreksi biaya',
  REVERSAL: 'Transaksi balik',
};

const ZERO = new Decimal(0);

/**
 * Satu-satunya penulis saldo, nilai, dan ledger stok. Semua modul memanggil service ini di
 * transaksi yang sama dengan dokumennya. Hak user atas BU diperiksa pemanggil.
 *
 * Kunci selalu diambil dengan urutan yang sama: master, nilai per BU dan item, saldo, lalu nomor.
 */
@Injectable()
export class StockPostingService {
  constructor(
    @Inject(PostingRules) private readonly rules: PostingRules,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(NumberingService) private readonly numbering: NumberingService,
  ) {}

  /** Hasilnya satu per gerakan, dengan urutan yang sama. Transfer diwakili sisi keluarnya. */
  async post(tx: Tx, ctx: ActorContext, posting: StockPosting): Promise<PostedStock[]> {
    const legs: Leg[] = [];
    const first: Leg[] = [];
    for (const move of posting.moves) {
      const [leg, incoming] = await this.legsOf(tx, ctx, move);
      first.push(leg);
      legs.push(leg, ...(incoming ? [incoming] : []));
    }
    const written = await this.write(tx, ctx, posting, legs);
    return first.map((leg) => written.get(leg)!);
  }

  /** Memeriksa aturan tanpa mengubah stok, supaya masalahnya diketahui sebelum diposting. */
  async check(tx: Tx, ctx: ActorContext, moves: StockMove[]): Promise<void> {
    for (const move of moves) await this.legsOf(tx, ctx, move);
  }

  /**
   * Membalik transaksi satu sisi, seluruhnya atau sebagian, dengan nilai dan akun lawan aslinya.
   * Transfer dikoreksi dengan transfer baru.
   */
  async reverse(tx: Tx, ctx: ActorContext, reversal: StockReversal): Promise<PostedStock[]> {
    const legs: Leg[] = [];
    for (const { ledgerId, qty } of [...reversal.entries].sort((a, b) =>
      a.ledgerId < b.ledgerId ? -1 : 1,
    )) {
      legs.push(await this.reversalOf(tx, ledgerId, qty, reversal.reference ?? null));
    }
    const written = await this.write(tx, ctx, reversal, legs);
    return legs.map((leg) => written.get(leg)!);
  }

  /**
   * Menyesuaikan nilai stok dengan biaya aktualnya. Yang tidak bisa dikurangkan dari persediaan,
   * karena stoknya sudah keluar, masuk selisih harga.
   */
  async revalue(
    tx: Tx,
    ctx: ActorContext,
    { entries, jobId, txnDate, source }: StockRevaluation,
  ): Promise<void> {
    const balances = await tx.stockBalance.findMany({
      where: { id: { in: entries.map(({ balanceId }) => balanceId) } },
      include: {
        item: { select: { itemCategoryId: true } },
        location: { select: { warehouse: { select: { id: true, businessUnitId: true } } } },
      },
    });
    const legs = entries.map(({ balanceId, value }): Leg => {
      const { itemId, item, location, locationId, binId, lotId } = balances.find(
        ({ id }) => id === balanceId,
      )!;
      return {
        txnType: 'COST_ADJ',
        itemId,
        itemCategoryId: item.itemCategoryId,
        businessUnitId: location.warehouse.businessUnitId,
        warehouseId: location.warehouse.id,
        locationId,
        binId,
        lotId,
        ownerCustomerId: null,
        qty: ZERO,
        valued: true,
        unitCost: null,
        adjustment: value,
        reasonCodeId: null,
        departmentId: null,
        jobId: jobId ?? null,
        wbsId: null,
        reference: null,
        value: ZERO,
        contraAccountId: null,
      };
    });
    await this.write(tx, ctx, { txnDate, source }, legs);
  }

  private async legsOf(tx: Tx, ctx: ActorContext, move: StockMove): Promise<[Leg, Leg?]> {
    // `for share` menahan perubahan master sampai transaksi ini selesai.
    const [item] = await tx.$queryRaw<
      {
        code: string;
        active: boolean;
        stockable: boolean;
        lotControl: boolean;
        itemCategoryId: string;
        defaultLotStatus: string;
      }[]
    >`select i.code, i.active, i.stockable, i.lot_control as "lotControl",
             i.item_category_id as "itemCategoryId", c.default_lot_status as "defaultLotStatus"
        from mdm.item i join mdm.item_category c on c.id = i.item_category_id
       where i.id = ${move.itemId}::uuid for share of i`;
    if (!item) throw unknown('Item tidak dikenal');

    const from = await placeOf(tx, move.locationId, move.binId);
    const to = move.to && (await placeOf(tx, move.to.locationId, move.to.binId));
    const reason = move.reasonCodeId
      ? await tx.reasonCode.findUnique({ where: { id: move.reasonCodeId } })
      : null;
    if (move.ownerCustomerId) {
      const owner = await tx.customer.findUnique({ where: { id: move.ownerCustomerId } });
      if (!owner?.active) throw unknown('Customer tidak dikenal atau nonaktif');
    }
    let lot = move.lotId ? await lotOf(tx, move.itemId, move.lotId) : undefined;
    assertMoveAllowed(move, {
      item,
      location: from,
      to,
      lot,
      reason: reason ?? undefined,
    });
    const inbound = INBOUND.includes(move.txnType);
    if (!lot && item.lotControl && move.lotNo) {
      lot = await findOrCreateLot(tx, ctx, move, item.defaultLotStatus);
    }

    const ownerCustomerId = move.ownerCustomerId ?? null;
    const qty = new Decimal(move.qty);
    const leg: Leg = {
      txnType: move.txnType,
      itemId: move.itemId,
      itemCategoryId: item.itemCategoryId,
      businessUnitId: from.businessUnitId,
      warehouseId: from.warehouseId,
      locationId: move.locationId,
      binId: move.binId ?? null,
      lotId: lot?.id ?? null,
      ownerCustomerId,
      qty: inbound ? qty : qty.negated(),
      valued: isValued(from.type, ownerCustomerId),
      unitCost: inbound && move.unitCost ? new Decimal(move.unitCost) : null,
      reasonCodeId: move.reasonCodeId ?? null,
      departmentId: move.departmentId ?? null,
      jobId: move.jobId ?? null,
      wbsId: move.wbsId ?? null,
      reference: move.reference ?? null,
      value: ZERO,
      contraAccountId: null,
    };
    if (!to || !move.to) return [leg];
    const heldLotId =
      lot && move.to.heldLotNo ? await splitHeldLot(tx, ctx, move, move.to.heldLotNo) : null;
    return [
      leg,
      {
        ...leg,
        txnType: 'TRANSFER_IN',
        businessUnitId: to.businessUnitId,
        warehouseId: to.warehouseId,
        locationId: move.to.locationId,
        binId: move.to.binId ?? null,
        lotId: heldLotId ?? leg.lotId,
        qty,
        pair: leg,
      },
    ];
  }

  private async reversalOf(
    tx: Tx,
    ledgerId: string,
    requested: string | undefined,
    reference: string | null,
  ): Promise<Leg> {
    // Dua transaksi balik untuk transaksi yang sama harus bergantian.
    await tx.$executeRaw`select pg_advisory_xact_lock(hashtextextended(${ledgerId}, 0))`;
    const original = await tx.stockLedger.findUnique({
      where: { id: ledgerId },
      include: { item: true, reversals: { select: { qty: true, value: true, contraValue: true } } },
    });
    if (!original) throw documentNotFound();
    if (['REVERSAL', 'COST_ADJ', 'TRANSFER_OUT', 'TRANSFER_IN'].includes(original.txnType)) {
      throw new ConflictException({
        code: 'NOT_REVERSIBLE',
        message: 'Transaksi ini tidak bisa dibalik. Koreksi dengan transfer atau transaksi baru.',
      });
    }
    const sum = (values: Decimal[]) => values.reduce((total, value) => total.plus(value), ZERO);
    const remaining = original.qty.plus(sum(original.reversals.map((row) => row.qty)));
    const qty = requested ? new Decimal(requested) : remaining.abs();
    if (qty.lessThanOrEqualTo(0) || qty.greaterThan(remaining.abs())) {
      throw new ConflictException({
        code: 'REVERSAL_EXCEEDS',
        message: remaining.isZero()
          ? `Transaksi ${original.txnNo} sudah dibalik seluruhnya`
          : `Qty melebihi sisa ${remaining.abs().toFixed()} dari transaksi ${original.txnNo}`,
      });
    }
    // Balikan terakhir membawa semua sisa nilai, supaya pembulatan tidak tertinggal.
    const value = qty.equals(remaining.abs())
      ? original.value.plus(sum(original.reversals.map((row) => row.contraValue)))
      : original.value.times(qty).dividedBy(original.qty.abs()).toDecimalPlaces(2);
    return {
      txnType: 'REVERSAL',
      itemId: original.itemId,
      itemCategoryId: original.item.itemCategoryId,
      businessUnitId: original.businessUnitId,
      warehouseId: original.warehouseId,
      locationId: original.locationId,
      binId: original.binId,
      lotId: original.lotId,
      ownerCustomerId: original.ownerCustomerId,
      qty: original.qty.isNegative() ? qty : qty.negated(),
      valued: original.valued,
      unitCost: null,
      reversal: {
        ledgerId,
        value: value.negated(),
        contraAccountId: original.contraAccountId,
      },
      reasonCodeId: original.reasonCodeId,
      departmentId: original.departmentId,
      jobId: original.jobId,
      wbsId: original.wbsId,
      reference,
      value: ZERO,
      contraAccountId: original.contraAccountId,
    };
  }

  private async write(
    tx: Tx,
    ctx: ActorContext,
    { txnDate, source, reserved = false }: Omit<StockPosting, 'moves'>,
    legs: Leg[],
  ): Promise<Map<Leg, PostedStock>> {
    if (legs.length === 0) throw new Error('Posting stok tanpa gerakan');
    if (txnDate > (await today(tx))) {
      throw new BadRequestException({
        code: 'DATE_IN_FUTURE',
        message: 'Tanggal transaksi tidak boleh lebih dari hari ini',
      });
    }
    const moving = legs.filter(({ adjustment }) => !adjustment);
    await assertNotCounting(tx, moving, source);
    const valuations = await lockValuations(tx, ctx, legs);
    for (const leg of moving.sort(byBalanceKey)) await changeBalance(tx, ctx, leg, reserved);
    for (const leg of legs) valueLeg(leg, valuations);
    await saveValuations(tx, valuations);

    const lines = await this.journalLines(tx, legs);
    const numbers = await this.numbersOf(tx, ctx, legs, txnDate);
    const postingId = randomUUID();
    const rows = await tx.stockLedger.createManyAndReturn({
      data: legs.map((leg, index) => ({
        organizationId: ctx.organizationId,
        txnNo: numbers[index]!,
        txnType: leg.txnType,
        txnDate: new Date(txnDate),
        postingId,
        itemId: leg.itemId,
        businessUnitId: leg.businessUnitId,
        warehouseId: leg.warehouseId,
        locationId: leg.locationId,
        binId: leg.binId,
        lotId: leg.lotId,
        ownerCustomerId: leg.ownerCustomerId,
        qty: leg.qty,
        value: leg.value,
        contraValue: contraOf(leg),
        valued: leg.valued,
        reasonCodeId: leg.reasonCodeId,
        departmentId: leg.departmentId,
        jobId: leg.jobId,
        wbsId: leg.wbsId,
        contraAccountId: leg.contraAccountId,
        reference: leg.reference,
        sourceType: source?.type ?? null,
        sourceId: source?.id ?? null,
        reversedLedgerId: leg.reversal?.ledgerId ?? null,
        createdBy: ctx.userId,
      })),
      select: { id: true, txnNo: true },
    });
    if (lines.length > 0) {
      await this.journals.post(tx, ctx, {
        journalDate: txnDate,
        businessUnitId: legs[0]!.businessUnitId,
        description: `${LABELS[legs[0]!.txnType]} ${source?.no ?? numbers[0]!}`,
        source: { type: 'STOCK_POSTING', id: postingId },
        lines,
      });
    }
    const ids = new Map(rows.map((row) => [row.txnNo, row.id]));
    return new Map(
      legs.map((leg, index) => [
        leg,
        {
          id: ids.get(numbers[index]!)!,
          txnNo: numbers[index]!,
          lotId: leg.lotId,
          value: leg.value.abs().toFixed(2),
        },
      ]),
    );
  }

  /** Nomor diambil per BU dengan urutan tetap, lalu dibagikan menurut urutan gerakan. */
  private async numbersOf(tx: Tx, ctx: ActorContext, legs: Leg[], txnDate: string) {
    const units = await tx.businessUnit.findMany({
      where: { id: { in: legs.map((leg) => leg.businessUnitId) } },
      select: { id: true, code: true },
      orderBy: { code: 'asc' },
    });
    const numbers: string[] = [];
    for (const { id, code } of units) {
      for (const [index, leg] of legs.entries()) {
        if (leg.businessUnitId === id) {
          numbers[index] = await this.numbering.next(tx, ctx, 'TX', code, txnDate);
        }
      }
    }
    return numbers;
  }

  private async journalLines(tx: Tx, legs: Leg[]): Promise<JournalLineInput[]> {
    const lines = new JournalLines();
    for (const leg of legs) {
      const contra = contraOf(leg);
      if (leg.value.isZero() && contra.isZero()) continue;
      // Pindah lokasi di BU yang sama tidak mengubah akun apa pun.
      const between = legs.find((other) => other.pair === leg) ?? leg.pair;
      if (between?.businessUnitId === leg.businessUnitId) continue;

      const { itemCategoryId, businessUnitId, reasonCodeId } = leg;
      const accountFor = (purpose: PostingPurpose) =>
        this.rules.accountFor(tx, { purpose, itemCategoryId, businessUnitId, reasonCodeId });
      lines.add(await accountFor('INVENTORY'), { businessUnitId }, leg.value);

      // Material dan hasil Job selalu lewat barang dalam proses.
      const purpose = purposeOf(leg);
      if (purpose) leg.contraAccountId = await accountFor(purpose);
      if (leg.contraAccountId) {
        const { departmentId, jobId, wbsId } = leg;
        lines.add(
          leg.contraAccountId,
          { businessUnitId, departmentId, jobId, wbsId },
          contra.negated(),
        );
      }
      const variance = contra.minus(leg.value);
      if (!variance.isZero()) {
        lines.add(await accountFor('COST_VARIANCE'), { businessUnitId }, variance);
      }
    }
    return lines.toInput();
  }
}

/** Nilai di sisi lawan; selisihnya dengan `value` masuk akun selisih harga. */
const contraOf = (leg: Leg): Decimal => leg.adjustment ?? leg.reversal?.value ?? leg.value;

/** Kegunaan akun lawan. Transaksi balik memakai akun lawan aslinya. */
function purposeOf({ txnType, jobId, wbsId, reversal }: Leg): PostingPurpose | undefined {
  if (reversal) return undefined;
  if (jobId) return 'WIP';
  return wbsId ? 'PROJECT_COST' : CONTRA[txnType];
}

interface Dimensions {
  businessUnitId: string;
  departmentId?: string | null;
  jobId?: string | null;
  wbsId?: string | null;
}

/** Menggabungkan baris dengan akun, dimensi, dan sisi yang sama. */
class JournalLines {
  private readonly lines = new Map<string, JournalLineInput>();

  /** Positif berarti debit, negatif berarti kredit. */
  add(
    accountId: string,
    { businessUnitId, departmentId = null, jobId = null, wbsId = null }: Dimensions,
    amount: Decimal,
  ): void {
    if (amount.isZero()) return;
    const side = amount.isNegative() ? 'credit' : 'debit';
    const key = [accountId, businessUnitId, departmentId, jobId, wbsId, side].join();
    const line = this.lines.get(key) ?? {
      accountId,
      businessUnitId,
      departmentId,
      jobId,
      wbsId,
      projectCostType: wbsId ? 'MATERIAL' : null,
      debit: '0',
      credit: '0',
    };
    line[side] = amount.abs().plus(line[side]).toFixed();
    this.lines.set(key, line);
  }

  toInput(): JournalLineInput[] {
    return [...this.lines.values()].sort(
      (a, b) => Number(a.debit === '0') - Number(b.debit === '0'),
    );
  }
}

interface Valuation {
  id: string;
  qty: Decimal;
  totalValue: Decimal;
}

const valuationKey = (row: { businessUnitId: string; itemId: string }) =>
  `${row.businessUnitId}/${row.itemId}`;

async function lockValuations(
  tx: Tx,
  ctx: ActorContext,
  legs: Leg[],
): Promise<Map<string, Valuation>> {
  const keys = new Map(
    legs.filter((leg) => leg.valued).map((leg) => [valuationKey(leg), leg] as const),
  );
  const locked = new Map<string, Valuation>();
  for (const [key, { businessUnitId, itemId }] of [...keys].sort(([a], [b]) => (a < b ? -1 : 1))) {
    // `do update` tanpa perubahan mengunci baris yang sudah ada, dan membuat yang belum ada.
    const [row] = await tx.$queryRaw<Valuation[]>`
      insert into inventory.item_valuation as v
        (organization_id, business_unit_id, item_id, qty, total_value)
      values (${ctx.organizationId}::uuid, ${businessUnitId}::uuid, ${itemId}::uuid, 0, 0)
      on conflict (organization_id, business_unit_id, item_id) do update set qty = v.qty
      returning id, qty, total_value as "totalValue"`;
    locked.set(key, row!);
  }
  return locked;
}

async function saveValuations(tx: Tx, valuations: Map<string, Valuation>): Promise<void> {
  for (const { id, qty, totalValue } of valuations.values()) {
    await tx.itemValuation.update({ where: { id }, data: { qty, totalValue } });
  }
}

/** Mengisi `leg.value` dan memperbarui jumlah serta nilai di BU-nya. */
function valueLeg(leg: Leg, valuations: Map<string, Valuation>): void {
  if (!leg.valued) return;
  const valuation = valuations.get(valuationKey(leg))!;
  const { qty: qtyBefore, totalValue } = valuation;
  const qty = leg.qty.abs();
  const average = () => totalValue.times(qty).dividedBy(qtyBefore).toDecimalPlaces(2);

  if (leg.adjustment) {
    // Stok yang sudah habis tidak bisa menanggung nilai.
    leg.value = qtyBefore.isZero() ? ZERO : Decimal.max(leg.adjustment, totalValue.negated());
  } else if (leg.qty.isNegative()) {
    const wanted = leg.reversal ? leg.reversal.value.abs() : average();
    // Yang menghabiskan stok membawa seluruh sisa nilai.
    const exhausts = qty.equals(qtyBefore);
    leg.value = (exhausts ? totalValue : Decimal.min(wanted, totalValue)).negated();
  } else if (leg.pair) {
    leg.value = leg.pair.value.negated();
  } else if (leg.reversal) {
    leg.value = leg.reversal.value;
  } else if (leg.unitCost) {
    leg.value = leg.unitCost.times(qty).toDecimalPlaces(2);
  } else if (qtyBefore.greaterThan(0)) {
    leg.value = average();
  } else {
    throw new BadRequestException({
      code: 'COST_REQUIRED',
      message: 'Harga satuan wajib diisi, karena item ini belum punya harga rata-rata di BU ini',
    });
  }
  valuation.qty = qtyBefore.plus(leg.qty);
  valuation.totalValue = totalValue.plus(leg.value);
}

const balanceKey = (leg: Leg) =>
  [leg.itemId, leg.locationId, leg.binId, leg.lotId, leg.ownerCustomerId].join();
const byBalanceKey = (a: Leg, b: Leg) =>
  balanceKey(a) < balanceKey(b) ? -1 : Number(balanceKey(a) > balanceKey(b));

async function changeBalance(
  tx: Tx,
  ctx: ActorContext,
  leg: Leg,
  reserved: boolean,
): Promise<void> {
  const { itemId, locationId, binId, lotId, ownerCustomerId } = leg;
  const qty = leg.qty.abs().toFixed();
  if (leg.qty.isPositive()) {
    await tx.$executeRaw`
      insert into inventory.stock_balance as b
        (organization_id, item_id, location_id, bin_id, lot_id, owner_customer_id, qty_on_hand)
      values (${ctx.organizationId}::uuid, ${itemId}::uuid, ${locationId}::uuid, ${binId}::uuid,
              ${lotId}::uuid, ${ownerCustomerId}::uuid, ${qty}::numeric)
      on conflict (organization_id, item_id, location_id, bin_id, lot_id, owner_customer_id)
      do update set qty_on_hand = b.qty_on_hand + excluded.qty_on_hand`;
    return;
  }
  const key = sql`item_id = ${itemId}::uuid and location_id = ${locationId}::uuid
    and bin_id is not distinct from ${binId}::uuid
    and lot_id is not distinct from ${lotId}::uuid
    and owner_customer_id is not distinct from ${ownerCustomerId}::uuid`;
  // Syarat qty di `where` membuat dua pengeluaran bersamaan tidak bisa sama-sama lolos.
  const changed = await tx.$executeRaw(
    reserved
      ? sql`update inventory.stock_balance
               set qty_on_hand = qty_on_hand - ${qty}::numeric,
                   qty_reserved = qty_reserved - ${qty}::numeric
             where ${key} and qty_reserved >= ${qty}::numeric`
      : sql`update inventory.stock_balance set qty_on_hand = qty_on_hand - ${qty}::numeric
             where ${key} and qty_on_hand - qty_reserved >= ${qty}::numeric`,
  );
  if (changed === 1) return;

  const balance = await tx.stockBalance.findFirst({
    where: { itemId, locationId, binId, lotId, ownerCustomerId },
  });
  throw await insufficient(tx, itemId, balance, qty);
}

/** REQ-5.1. */
export async function insufficient(
  tx: Tx,
  itemId: string,
  balance: { qtyOnHand: Decimal; qtyReserved: Decimal } | null,
  requested: string,
): Promise<ConflictException> {
  const { code } = await tx.item.findUniqueOrThrow({ where: { id: itemId } });
  const { qtyOnHand, qtyReserved } = balance ?? { qtyOnHand: ZERO, qtyReserved: ZERO };
  const local = (value: string) => value.replace('.', ',');
  const booked = qtyReserved.isZero() ? '' : `, dipesan ${local(qtyReserved.toFixed())}`;
  return new ConflictException({
    code: 'STOCK_INSUFFICIENT',
    message:
      `Stok ${code} tidak cukup: saldo ${local(qtyOnHand.toFixed())}${booked}, ` +
      `diminta ${local(requested)}`,
    details: { itemId, available: qtyOnHand.minus(qtyReserved).toFixed(), requested },
  });
}

/**
 * Selama opname, stok di lokasi yang dihitung tidak boleh bergerak kecuali oleh opname itu sendiri.
 * Snapshot mengunci lokasi yang sama, jadi posting yang sedang berjalan ikut terhitung.
 */
async function assertNotCounting(
  tx: Tx,
  legs: Leg[],
  source: StockSource | undefined,
): Promise<void> {
  const ids = [...new Set(legs.map((leg) => leg.locationId))];
  await tx.$queryRaw`
    select 1 from mdm.location where id = any(${ids}::uuid[]) order by id for share`;
  const [counting] = await tx.$queryRaw<{ countNo: string; code: string }[]>`
    select c.count_no as "countNo", l.code
      from inventory.stock_count c
      join mdm.location l on l.warehouse_id = c.warehouse_id
       and (l.id = c.location_id
            or c.location_id is null and l.type <> all(${UNCOUNTED_LOCATIONS}::text[]))
     where l.id = any(${ids}::uuid[]) and c.status in ('COUNTING', 'SUBMITTED', 'REJECTED')
       and c.id <> ${source?.type === 'SC' ? source.id : randomUUID()}::uuid
     limit 1`;
  if (counting) {
    throw new ConflictException({
      code: 'LOCATION_COUNTING',
      message: `Lokasi ${counting.code} sedang diopname (${counting.countNo}). Coba lagi setelah selesai.`,
    });
  }
}

interface Place extends PlaceFacts {
  warehouseId: string;
  businessUnitId: string;
}

async function placeOf(
  tx: Tx,
  locationId: string,
  binId: string | null | undefined,
): Promise<Place> {
  const [location] = await tx.$queryRaw<Place[]>`
    select l.code, l.type, l.active, l.bin_control as "binControl",
           l.warehouse_id as "warehouseId", w.business_unit_id as "businessUnitId"
      from mdm.location l join mdm.warehouse w on w.id = l.warehouse_id
     where l.id = ${locationId}::uuid for share of l`;
  if (!location) throw unknown('Lokasi tidak dikenal');
  if (!binId) return location;
  const [bin] = await tx.$queryRaw<{ locationId: string; active: boolean }[]>`
    select location_id as "locationId", active from mdm.bin
     where id = ${binId}::uuid and location_id = ${locationId}::uuid for share`;
  return { ...location, bin };
}

interface Lot {
  id: string;
  lotNo: string;
  qualityStatus: string;
}

async function lotOf(tx: Tx, itemId: string, lotId: string): Promise<Lot> {
  // Status lot tidak bisa berubah di antara pemeriksaan dan pengeluaran.
  const [lot] = await tx.$queryRaw<Lot[]>`
    select id, lot_no as "lotNo", quality_status as "qualityStatus" from inventory.item_lot
     where id = ${lotId}::uuid and item_id = ${itemId}::uuid for share`;
  if (!lot) throw unknown('Lot tidak dikenal untuk item ini');
  return lot;
}

/** REQ-4.18. Lot baru mendapat status bawaan kategori item. */
/** Lot baru berstatus ditahan, yang tetap menunjuk lot asal pertamanya. */
async function splitHeldLot(
  tx: Tx,
  ctx: ActorContext,
  { itemId, lotId }: StockMove,
  lotNo: string,
): Promise<string> {
  const { sourceLotId } = await tx.itemLot.findUniqueOrThrow({ where: { id: lotId! } });
  const { id } = await tx.itemLot.upsert({
    where: {
      organizationId_itemId_lotNo: { organizationId: ctx.organizationId, itemId, lotNo },
    },
    create: {
      organizationId: ctx.organizationId,
      itemId,
      lotNo,
      qualityStatus: 'HOLD',
      sourceLotId: sourceLotId ?? lotId!,
    },
    update: {},
  });
  return id;
}

async function findOrCreateLot(
  tx: Tx,
  ctx: ActorContext,
  { itemId, lotNo, txnType }: StockMove,
  defaultStatus: string,
): Promise<Lot> {
  const { organizationId } = ctx;
  const [created] = await tx.itemLot.createManyAndReturn({
    data: { organizationId, itemId, lotNo: lotNo!, qualityStatus: defaultStatus },
    select: { id: true },
    skipDuplicates: true,
  });
  const { id } =
    created ??
    (await tx.itemLot.findUniqueOrThrow({
      where: { organizationId_itemId_lotNo: { organizationId, itemId, lotNo: lotNo! } },
    }));
  const lot = await lotOf(tx, itemId, id);
  const fresh = txnType === 'RECEIPT' || txnType === 'PROD_RECEIPT';
  if (fresh && defaultStatus !== 'PASS' && lot.qualityStatus !== defaultStatus) {
    throw new ConflictException({
      code: 'LOT_ALREADY_INSPECTED',
      message: `Lot ${lot.lotNo} sudah diperiksa QC. Terima barang baru dengan nomor lot lain.`,
    });
  }
  return lot;
}

const unknown = (message: string) =>
  new BadRequestException({ code: 'UNKNOWN_REFERENCE', message });
