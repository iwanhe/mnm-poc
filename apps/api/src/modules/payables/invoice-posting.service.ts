import { Inject, Injectable } from '@nestjs/common';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import { BudgetControl } from '../engineering/budget-control.service.js';
import type { PostingPurpose } from '../finance/finance.dto.js';
import { JournalService } from '../finance/journal.service.js';
import { PostingRules } from '../finance/posting-rules.service.js';
import { StockPostingService } from '../inventory/stock-posting.service.js';
import { UNVALUED_LOCATIONS } from '../inventory/stock.types.js';
import { type ReceiptBilling, receiptBilling } from '../procurement/receipt-billing.js';
import { SignedLines } from './signed-lines.js';

type Amount = InstanceType<typeof Decimal>;

const ZERO = new Decimal(0);

export interface PostableLine {
  id: string;
  goodsReceiptLineId: string | null;
  serviceReceiptId: string | null;
  accountId: string | null;
  departmentId: string | null;
  qty: Amount;
  amount: Amount;
  clearedAmount: Amount;
  stockAmount: Amount;
  costAmount: Amount;
  varianceAmount: Amount;
}

export interface PostableInvoice {
  id: string;
  invoiceNo: string;
  vendorInvoiceNo: string;
  businessUnitId: string;
  vendor: { name: string };
  vatAmount: Amount;
  vatRate: { accountId: string } | null;
  withholdingAmount: Amount;
  withholdingRate: { accountId: string } | null;
  totalAmount: Amount;
  lines: PostableLine[];
}

/** Ke mana nilai satu baris faktur dibebankan. */
interface Split {
  cleared: Amount;
  stock: Amount;
  cost: Amount;
  variance: Amount;
}

/**
 * Jurnal faktur vendor. Penerimaan belum ditagih dihapus sebesar nilai penerimaannya. Selisihnya
 * menambah nilai persediaan untuk bagian yang masih di stok, biaya Job atau proyek untuk jasa yang
 * tujuannya masih berjalan, dan sisanya menjadi beban (REQ-22.4).
 */
@Injectable()
export class InvoicePosting {
  constructor(
    @Inject(BudgetControl) private readonly budgets: BudgetControl,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(PostingRules) private readonly rules: PostingRules,
    @Inject(StockPostingService) private readonly stock: StockPostingService,
  ) {}

  /** Mengembalikan id jurnalnya, setelah mencatat pembagian nilai di setiap baris. */
  async post(
    tx: Tx,
    ctx: ActorContext,
    invoice: PostableInvoice,
    postingDate: string,
  ): Promise<string> {
    const receipts = await receiptsOf(tx, invoice.lines);
    const targets = await targetsOf(tx, invoice.lines);
    const onHand = new OnHand(tx, invoice.businessUnitId);
    const splits = new Map<string, Split>();
    for (const line of invoice.lines) {
      const receipt = receiptOf(receipts, line);
      if (!receipt) continue;
      const cleared = expectedFor(receipt, line.qty);
      const difference = line.amount.minus(cleared);
      const stock =
        receipt.kind === 'GOODS' && !difference.isZero()
          ? await onHand.shareOf(receipt, line.qty, difference)
          : ZERO;
      const cost = targets.has(line.serviceReceiptId!) ? difference : ZERO;
      splits.set(line.id, {
        cleared,
        stock,
        cost,
        variance: difference.minus(stock).minus(cost),
      });
    }
    for (const [id, split] of splits) {
      await tx.vendorInvoiceLine.update({
        where: { id },
        data: {
          clearedAmount: split.cleared,
          stockAmount: split.stock,
          costAmount: split.cost,
          varianceAmount: split.variance,
        },
      });
    }
    const wbsIds = [...targets.values()].map(({ wbsId }) => wbsId);
    return this.budgets.guard(tx, wbsIds, () =>
      this.record(tx, ctx, invoice, postingDate, {
        sourceType: 'VENDOR_INVOICE',
        description: `Faktur ${invoice.vendorInvoiceNo}, ${invoice.vendor.name}`,
        sign: 1,
        receipts,
        targets,
        splits,
      }),
    );
  }

  /** Kebalikan jurnalnya. Selisih harga dibagi lagi menurut stok yang tersisa sekarang. */
  async cancel(
    tx: Tx,
    ctx: ActorContext,
    invoice: PostableInvoice,
    postingDate: string,
  ): Promise<string> {
    const receipts = await receiptsOf(tx, invoice.lines);
    const onHand = new OnHand(tx, invoice.businessUnitId);
    const splits = new Map<string, Split>();
    for (const line of invoice.lines) {
      const receipt = receiptOf(receipts, line);
      if (!receipt) continue;
      const priceDifference = line.stockAmount.plus(line.varianceAmount);
      const stock =
        receipt.kind === 'GOODS' && !priceDifference.isZero()
          ? await onHand.shareOf(receipt, line.qty, priceDifference)
          : ZERO;
      splits.set(line.id, {
        cleared: line.clearedAmount,
        stock,
        cost: line.costAmount,
        variance: priceDifference.minus(stock),
      });
    }
    return this.record(tx, ctx, invoice, postingDate, {
      sourceType: 'VENDOR_INVOICE_CANCELLATION',
      description: `Pembatalan faktur ${invoice.vendorInvoiceNo}, ${invoice.vendor.name}`,
      sign: -1,
      receipts,
      targets: await targetsOf(tx, invoice.lines, false),
      splits,
    });
  }

  private async record(
    tx: Tx,
    ctx: ActorContext,
    invoice: PostableInvoice,
    postingDate: string,
    entry: {
      sourceType: string;
      description: string;
      sign: 1 | -1;
      receipts: ReceiptBilling[];
      targets: Map<string, Target>;
      splits: Map<string, Split>;
    },
  ): Promise<string> {
    const { receipts, targets, splits, sign } = entry;
    const { businessUnitId } = invoice;
    const lines = new SignedLines();
    const revalued = new Map<string, Amount>();
    for (const line of invoice.lines) {
      const receipt = receiptOf(receipts, line);
      if (!receipt) {
        const { accountId, departmentId, amount } = line;
        lines.add(accountId!, { businessUnitId, departmentId }, amount.times(sign));
        continue;
      }
      const { itemCategoryId } = await tx.item.findUniqueOrThrow({
        where: { id: receipt.itemId },
        select: { itemCategoryId: true },
      });
      const accountFor = (purpose: PostingPurpose) =>
        this.rules.accountFor(tx, { purpose, businessUnitId, itemCategoryId });
      const { cleared, stock, cost, variance } = splits.get(line.id)!;
      if (!cleared.isZero()) {
        lines.add(receipt.accountId!, { businessUnitId }, cleared.times(sign));
      }
      if (!stock.isZero()) {
        // Koreksi stok memakai penerimaan sebagai lawannya, jadi di sini akunnya menjadi nol lagi.
        lines.add(await accountFor('RECEIPT'), { businessUnitId }, stock.times(sign));
        const balanceId = await balanceOf(tx, businessUnitId, receipt);
        revalued.set(balanceId, (revalued.get(balanceId) ?? ZERO).plus(stock.times(sign)));
      }
      const target = targets.get(line.serviceReceiptId!);
      if (!cost.isZero() && target) {
        lines.add(
          await accountFor(target.wbsId ? 'PROJECT_COST' : 'WIP'),
          {
            businessUnitId,
            ...(target.wbsId
              ? { wbsId: target.wbsId, projectCostType: 'SUBCON' as const }
              : { jobId: target.jobId }),
          },
          cost.times(sign),
        );
      }
      if (!variance.isZero()) {
        lines.add(await accountFor('COST_VARIANCE'), { businessUnitId }, variance.times(sign));
      }
    }
    if (invoice.vatRate) {
      lines.add(invoice.vatRate.accountId, { businessUnitId }, invoice.vatAmount.times(sign));
    }
    if (invoice.withholdingRate) {
      const { accountId } = invoice.withholdingRate;
      lines.add(accountId, { businessUnitId }, invoice.withholdingAmount.times(-sign));
    }
    const payable = await this.rules.accountFor(tx, { purpose: 'PAYABLE', businessUnitId });
    lines.add(payable, { businessUnitId }, invoice.totalAmount.times(-sign));

    const entries = [...revalued]
      .map(([balanceId, value]) => ({ balanceId, value }))
      .filter(({ value }) => !value.isZero());
    if (entries.length > 0) {
      await this.stock.revalue(tx, ctx, {
        txnDate: postingDate,
        source: { type: entry.sourceType, id: invoice.id, no: invoice.invoiceNo },
        entries,
      });
    }
    const { id } = await this.journals.post(tx, ctx, {
      journalDate: postingDate,
      businessUnitId,
      description: entry.description.slice(0, 200),
      source: { type: entry.sourceType, id: invoice.id },
      lines: lines.toInput(),
    });
    return id;
  }
}

/** Nilai penerimaan untuk qty ini. Yang terakhir difaktur membawa semua sisanya. */
export function expectedFor(receipt: ReceiptBilling, qty: Amount): Amount {
  const openQty = receipt.qty.minus(receipt.billedQty);
  const openAmount = receipt.amount.minus(receipt.billedAmount);
  if (qty.greaterThanOrEqualTo(openQty)) return openAmount;
  return Decimal.min(
    openAmount,
    qty.times(receipt.unitPrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
  );
}

const receiptsOf = (tx: Tx, lines: PostableLine[]) =>
  receiptBilling(
    tx,
    lines.flatMap((line) => line.goodsReceiptLineId ?? line.serviceReceiptId ?? []),
  );

export const receiptOf = (
  receipts: ReceiptBilling[],
  line: Pick<PostableLine, 'goodsReceiptLineId' | 'serviceReceiptId'>,
) => receipts.find(({ id }) => id === (line.goodsReceiptLineId ?? line.serviceReceiptId));

interface Target {
  jobId: string | null;
  wbsId: string | null;
}

/** Job atau pekerjaan proyek yang menanggung jasanya, dan bila diminta hanya yang masih berjalan. */
async function targetsOf(
  tx: Tx,
  lines: PostableLine[],
  runningOnly = true,
): Promise<Map<string, Target>> {
  const ids = lines.flatMap(({ serviceReceiptId }) => serviceReceiptId ?? []);
  const rows = await tx.serviceReceipt.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      jobId: true,
      wbsId: true,
      job: { select: { status: true } },
      wbs: { select: { project: { select: { status: true } } } },
    },
  });
  return new Map(
    rows
      .filter(({ job, wbs }) =>
        runningOnly ? (job ? job.status !== 'CLOSED' : wbs?.project.status === 'ACTIVE') : true,
      )
      .map(({ id, jobId, wbsId }) => [id, { jobId, wbsId }]),
  );
}

/** Stok bernilai milik sendiri di BU ini, dan untuk item berlot hanya lot yang diterima. */
const stockWhere = (businessUnitId: string, { itemId, lotId }: ReceiptBilling) => ({
  itemId,
  ...(lotId && { lotId }),
  ownerCustomerId: null,
  qtyOnHand: { gt: 0 },
  location: { type: { notIn: UNVALUED_LOCATIONS }, warehouse: { businessUnitId } },
});

async function balanceOf(tx: Tx, businessUnitId: string, receipt: ReceiptBilling): Promise<string> {
  const { id } = await tx.stockBalance.findFirstOrThrow({
    where: stockWhere(businessUnitId, receipt),
    select: { id: true },
    orderBy: [{ qtyOnHand: 'desc' }, { id: 'asc' }],
  });
  return id;
}

/** Bagian selisih harga untuk barang yang masih di stok. Stok yang sama tidak dihitung dua kali. */
class OnHand {
  private readonly left = new Map<string, Amount>();

  constructor(
    private readonly tx: Tx,
    private readonly businessUnitId: string,
  ) {}

  async shareOf(receipt: ReceiptBilling, qty: Amount, difference: Amount): Promise<Amount> {
    const key = `${receipt.itemId}/${receipt.lotId}`;
    const left = this.left.get(key) ?? (await this.load(receipt));
    const held = Decimal.min(left, qty);
    this.left.set(key, left.minus(held));
    return difference.times(held).dividedBy(qty).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  }

  private async load(receipt: ReceiptBilling): Promise<Amount> {
    // Selama nilainya terkunci, stok item ini tidak bisa bergerak.
    await this.tx.$queryRaw`
      select id from inventory.item_valuation
       where item_id = ${receipt.itemId}::uuid and business_unit_id = ${this.businessUnitId}::uuid
         for update`;
    const { _sum: sum } = await this.tx.stockBalance.aggregate({
      where: stockWhere(this.businessUnitId, receipt),
      _sum: { qtyOnHand: true },
    });
    return sum.qtyOnHand ?? ZERO;
  }
}
