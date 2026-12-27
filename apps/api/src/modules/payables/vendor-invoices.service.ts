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
  today,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { lineAmount, needsDirector, totalOf } from '../../platform/money/amounts.js';
import type { TaxKind } from '../finance/finance.dto.js';
import { PostingRules } from '../finance/posting-rules.service.js';
import { reference, stockItem, toStockItem } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { MasterRecords } from '../master-data/master-records.service.js';
import { type ReceiptBilling, receiptBilling } from '../procurement/receipt-billing.js';
import { balancesOf, paymentsOf } from './invoice-balances.js';
import { expectedFor, InvoicePosting, receiptOf } from './invoice-posting.service.js';
import type {
  InvoiceBalanceDto,
  InvoiceCommand,
  InvoiceDetailDto,
  InvoiceKind,
  InvoicePageDto,
  InvoiceReasonDto,
  InvoiceRowDto,
  InvoiceStatus,
  ListInvoicesQuery,
  ListUnbilledReceiptsQuery,
  SaveInvoiceDto,
  UnbilledReceiptDto,
  UpdateInvoiceDto,
} from './vendor-invoices.dto.js';

type Amount = InstanceType<typeof Decimal>;

const ZERO = new Decimal(0);
/** Beda pembulatan pajak yang masih wajar antara faktur dan hitungan tarif. */
const TAX_ROUNDING = 100;
/** Selisih per baris di bawah satu rupiah adalah pembulatan, bukan beda harga. */
const PRICE_ROUNDING = 1;

const summary = {
  id: true,
  invoiceNo: true,
  kind: true,
  status: true,
  vendor: reference,
  businessUnit: reference,
  vendorInvoiceNo: true,
  invoiceDate: true,
  dueDate: true,
  totalAmount: true,
} as const satisfies Prisma.VendorInvoiceSelect;

const taxRate = {
  select: { ...reference.select, rate: true, accountId: true },
} as const satisfies Prisma.TaxRateDefaultArgs;

const full = {
  ...summary,
  businessUnitId: true,
  vendorId: true,
  postingDate: true,
  paymentTerm: reference,
  vatRate: taxRate,
  vatAmount: true,
  withholdingRate: taxRate,
  withholdingAmount: true,
  netAmount: true,
  payableAccountId: true,
  notes: true,
  journal: { select: { id: true, journalNo: true } },
  createdAt: true,
  creator: { select: { displayName: true } },
  version: true,
  lines: {
    include: {
      account: reference,
      department: reference,
      goodsReceiptLine: { select: { receiptId: true } },
    },
    orderBy: { lineNo: 'asc' },
  },
} as const satisfies Prisma.VendorInvoiceSelect;

type Row = Prisma.VendorInvoiceGetPayload<{ select: typeof summary }>;
type Full = Prisma.VendorInvoiceGetPayload<{ select: typeof full }>;

/** Faktur vendor dengan pencocokan PO, penerimaan, dan faktur (REQ-22.1 sampai 22.5). */
@Injectable()
export class VendorInvoices implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(InvoicePosting) private readonly posting: InvoicePosting,
    @Inject(MasterRecords) private readonly records: MasterRecords,
    @Inject(PostingRules) private readonly rules: PostingRules,
  ) {}

  onModuleInit(): void {
    const setStatus = async (tx: Tx, id: string, status: InvoiceStatus) => {
      await tx.vendorInvoice.update({
        where: { id, status: 'SUBMITTED' },
        data: { status, version: { increment: 1 } },
      });
    };
    this.approvals.register('VI', {
      onApproved: async (tx, ctx, { docId }) => {
        await this.lockOrders(tx, docId);
        await this.post(tx, ctx, await this.read(tx, docId));
      },
      onRejected: (tx, _, { docId }) => setStatus(tx, docId, 'REJECTED'),
      onWithdrawn: (tx, _, { docId }) => setStatus(tx, docId, 'DRAFT'),
    });
  }

  async list(tx: Tx, ctx: ActorContext, query: ListInvoicesQuery): Promise<InvoicePageDto> {
    const { search, status, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.VendorInvoiceWhereInput = {
      businessUnitId: readableBusinessUnits(ctx),
      ...(status && { status }),
      ...(search && {
        OR: [
          { invoiceNo: contains },
          { vendorInvoiceNo: contains },
          { vendor: { name: contains } },
        ],
      }),
    };
    const rows = await tx.vendorInvoice.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.vendorInvoice.count({ where }) };
  }

  /** Penerimaan yang belum difaktur, dari yang paling lama. */
  async unbilled(
    tx: Tx,
    ctx: ActorContext,
    { vendorId, businessUnitId }: ListUnbilledReceiptsQuery,
  ): Promise<UnbilledReceiptDto[]> {
    const units = await tx.businessUnit.findMany({
      where: {
        AND: [{ id: readableBusinessUnits(ctx) }, businessUnitId ? { id: businessUnitId } : {}],
      },
      ...reference,
    });
    const found = await tx.$queryRaw<{ id: string }[]>`
      select id from procurement.receipt_billing
       where qty > billed_qty + pending_qty
         and business_unit_id = any(${units.map(({ id }) => id)}::uuid[])
         and (${vendorId ?? null}::uuid is null or vendor_id = ${vendorId ?? null}::uuid)
       order by receipt_date, receipt_no, id limit 500`;
    const rows = await receiptBilling(
      tx,
      found.map(({ id }) => id),
    );
    const vendors = await tx.vendor.findMany({
      where: { id: { in: rows.map((row) => row.vendorId) } },
      ...reference,
    });
    const items = await itemsOf(tx, rows);
    return found.map(({ id }) => {
      const row = rows.find((receipt) => receipt.id === id)!;
      const qty = openQtyOf(row);
      return {
        id,
        vendor: vendors.find((vendor) => vendor.id === row.vendorId)!,
        businessUnit: units.find((unit) => unit.id === row.businessUnitId)!,
        order: { id: row.orderId, docNo: row.poNo },
        receiptNo: row.receiptNo,
        receiptDate: isoDate(row.receiptDate),
        reference: row.reference,
        item: items.get(row.itemId)!,
        qty: qty.toFixed(),
        unitPrice: row.unitPrice.toFixed(),
        amount: expectedFor(row, qty).toFixed(2),
      };
    });
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<InvoiceDetailDto> {
    const row = await tx.vendorInvoice.findFirst({
      where: { id, businessUnitId: readableBusinessUnits(ctx) },
      select: full,
    });
    if (!row) throw documentNotFound();
    const receipts = await receiptsFor(tx, row);
    const items = await itemsOf(tx, receipts);
    const decidableStepId = await this.approvals.decidableStepOf(tx, ctx, id);
    const settled = row.status === 'POSTED' || row.status === 'CANCELLED';
    return {
      ...toRow(row),
      postingDate: isoDate(row.postingDate),
      paymentTerm: row.paymentTerm,
      netAmount: row.netAmount.toFixed(2),
      vat: toTax(row.vatRate, row.vatAmount),
      withholding: toTax(row.withholdingRate, row.withholdingAmount),
      notes: row.notes,
      lines: row.lines.map((line) => {
        const receipt = receiptOf(receipts, line);
        const item = receipt && items.get(receipt.itemId);
        return {
          id: line.id,
          receiptId: receipt?.id ?? null,
          order: receipt ? { id: receipt.orderId, docNo: receipt.poNo } : null,
          receiptNo: receipt?.receiptNo ?? null,
          account: line.account,
          department: line.department,
          description: line.description ?? (item ? `${item.code} ${item.name}` : ''),
          uom: item?.uom ?? null,
          qty: line.qty.toFixed(),
          openQty: receipt && !settled ? openFor(row, line, receipt).toFixed() : null,
          unitPrice: line.unitPrice.toFixed(),
          orderPrice: receipt?.unitPrice.toFixed() ?? null,
          amount: line.amount.toFixed(2),
          variance: !receipt
            ? '0.00'
            : line.amount
                .minus(settled ? line.clearedAmount : expectedFor(receipt, line.qty))
                .toFixed(2),
        };
      }),
      balance: await balanceDto(tx, row),
      payments: await paymentsOf(tx, id),
      journal: row.journal && { id: row.journal.id, docNo: row.journal.journalNo },
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      version: row.version,
      // Yang diminta memutuskan bukan pengajunya, jadi tidak bisa menarik.
      commands: decidableStepId ? [] : commandsFor(ctx, row),
      decidableStepId,
      approvals: await this.approvals.history(tx, 'VI', id),
    };
  }

  async create(tx: Tx, ctx: ActorContext, body: SaveInvoiceDto): Promise<CreatedDocumentDto> {
    assertCanActIn(ctx, body.businessUnitId);
    const { lines, ...data } = await this.contentOf(tx, body);
    await assertUnique(tx, body);
    const invoiceNo = await this.documents.nextNumber(tx, ctx, 'VI', body.businessUnitId);
    const { organizationId } = ctx;
    const { id } = await tx.vendorInvoice.create({
      data: { ...data, organizationId, invoiceNo, createdBy: ctx.userId },
      select: { id: true },
    });
    await tx.vendorInvoiceLine.createMany({
      data: lines.map((line) => ({ ...line, organizationId, vendorInvoiceId: id })),
    });
    await this.documents.record(tx, ctx, 'vendor_invoice', 'created', id, { invoiceNo });
    return { id, docNo: invoiceNo };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, ...body }: UpdateInvoiceDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertEditable(row.status);
    assertCanActIn(ctx, body.businessUnitId);
    const { lines, ...data } = await this.contentOf(tx, body);
    if (data.kind !== row.kind) {
      throw invalid('KIND_FIXED', 'Faktur PO dan biaya umum tidak bisa ditukar. Buat faktur baru.');
    }
    await assertUnique(tx, body, id);
    const { organizationId } = ctx;
    await tx.vendorInvoiceLine.deleteMany({ where: { vendorInvoiceId: id } });
    await tx.vendorInvoiceLine.createMany({
      data: lines.map((line) => ({ ...line, organizationId, vendorInvoiceId: id })),
    });
    await tx.vendorInvoice.update({
      where: { id },
      data: { ...data, version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'vendor_invoice', 'updated', id);
  }

  /**
   * Faktur yang cocok langsung menjadi utang. Yang harganya berbeda dan yang tanpa PO menunggu
   * keputusan Finance lain, ditambah Direktur di atas batas nilainya (K-20). Qty yang melebihi
   * penerimaan ditahan sampai barangnya datang atau fakturnya diperbaiki.
   */
  async submit(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    await this.lockOrders(tx, id);
    const row = await this.lock(tx, ctx, id, version);
    assertEditable(row.status);
    const receipts = await receiptsFor(tx, row);
    let difference = ZERO;
    for (const line of row.lines) {
      const receipt = receiptOf(receipts, line);
      if (!receipt) {
        if (row.kind === 'ORDER') {
          throw new ConflictException({
            code: 'RECEIPT_CANCELLED',
            message: 'Ada penerimaan yang sudah dibatalkan. Hapus barisnya dari faktur.',
          });
        }
        continue;
      }
      const open = openFor(row, line, receipt);
      if (line.qty.greaterThan(open)) {
        throw new ConflictException({
          code: 'QTY_EXCEEDS_RECEIPT',
          message:
            `Qty ${receipt.receiptNo} di faktur ${local(line.qty)}, padahal yang diterima dan belum ` +
            `difaktur ${local(open)}. Tunggu barangnya, atau minta vendor memperbaiki fakturnya.`,
        });
      }
      const variance = line.amount.minus(expectedFor(receipt, line.qty)).abs();
      if (variance.greaterThanOrEqualTo(PRICE_ROUNDING)) difference = difference.plus(variance);
    }
    if (row.kind === 'ORDER' && difference.isZero()) {
      await this.post(tx, ctx, row);
      return;
    }
    const judged = row.kind === 'ORDER' ? difference : row.totalAmount;
    await this.approvals.submit(tx, ctx, {
      docType: 'VI',
      docId: id,
      docNo: row.invoiceNo,
      title: (row.kind === 'ORDER'
        ? `Selisih harga faktur ${row.vendorInvoiceNo}, ${row.vendor.name}`
        : `Biaya umum ${row.vendorInvoiceNo}, ${row.vendor.name}`
      ).slice(0, 200),
      amount: judged.toFixed(),
      businessUnitId: row.businessUnitId,
      steps: [
        { role: 'FINANCE' },
        ...(needsDirector(judged) ? [{ role: 'DIRECTOR' } as const] : []),
      ],
    });
    await tx.vendorInvoice.update({
      where: { id },
      data: { status: 'SUBMITTED', version: { increment: 1 } },
    });
  }

  withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'VI', id);
  }

  async cancel(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, reason }: InvoiceReasonDto,
  ): Promise<void> {
    await this.lockOrders(tx, id);
    const row = await this.lock(tx, ctx, id, version);
    if (!CANCELLABLE.includes(row.status)) {
      throw wrongStatus('Faktur ini tidak bisa dibatalkan sekarang');
    }
    if (row.status === 'POSTED') {
      const [balance] = await balancesOf(tx, [id]);
      if (!balance!.outstanding.equals(row.totalAmount) || !balance!.pending.isZero()) {
        throw wrongStatus('Faktur ini sudah atau sedang dibayar. Batalkan dulu pembayarannya.');
      }
      await this.posting.cancel(tx, ctx, row, await today(tx));
    }
    await tx.vendorInvoice.update({
      where: { id },
      data: { status: 'CANCELLED', version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'vendor_invoice', 'cancelled', id, { reason });
  }

  private async post(tx: Tx, ctx: ActorContext, row: Full): Promise<void> {
    const payableAccountId = await this.rules.accountFor(tx, {
      purpose: 'PAYABLE',
      businessUnitId: row.businessUnitId,
    });
    const journalId = await this.posting.post(
      tx,
      ctx,
      { ...row, payableAccountId },
      isoDate(row.postingDate),
    );
    await tx.vendorInvoice.update({
      where: { id: row.id },
      data: { status: 'POSTED', journalId, payableAccountId, version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'vendor_invoice', 'posted', row.id);
  }

  /** Isi faktur, dengan pajak dan jumlahnya yang sudah dihitung. */
  private async contentOf(tx: Tx, body: SaveInvoiceDto) {
    const { receipts, expenses, vendorId, businessUnitId, paymentTermId } = body;
    if (receipts.length > 0 === expenses.length > 0) {
      throw invalid('LINES_REQUIRED', 'Isi baris penerimaan, atau baris biaya umum');
    }
    if (body.postingDate > (await today(tx)) || body.invoiceDate > body.postingDate) {
      throw invalid(
        'DATES_INVALID',
        'Tanggal faktur tidak boleh sesudah tanggal buku, dan tanggal buku tidak boleh sesudah hari ini',
      );
    }
    await this.records.requireActive(tx, 'vendor', vendorId);
    await this.records.requireActive(tx, 'payment_term', paymentTermId);
    const lines =
      receipts.length > 0
        ? await this.receiptLines(tx, vendorId, businessUnitId, receipts)
        : await this.expenseLines(tx, expenses);
    const netAmount = totalOf(lines.map(({ amount }) => amount));
    if (netAmount.isZero()) throw invalid('AMOUNT_REQUIRED', 'Nilai fakturnya nol');
    const serviceAmount = sumOf(lines.filter(({ service }) => service));
    const vatAmount = await taxOf(tx, 'VAT_INPUT', body.vatRateId, body.vatAmount, netAmount);
    const withholdingAmount = await taxOf(
      tx,
      'WITHHOLDING',
      body.withholdingRateId,
      body.withholdingAmount,
      serviceAmount,
    );
    const { days } = await tx.paymentTerm.findUniqueOrThrow({ where: { id: paymentTermId } });
    const invoiceDate = new Date(body.invoiceDate);
    const dueDate = new Date(invoiceDate);
    dueDate.setUTCDate(dueDate.getUTCDate() + days);
    return {
      kind: (receipts.length > 0 ? 'ORDER' : 'GENERAL') satisfies InvoiceKind,
      vendorId,
      businessUnitId,
      vendorInvoiceNo: body.vendorInvoiceNo,
      invoiceDate,
      postingDate: new Date(body.postingDate),
      dueDate,
      paymentTermId,
      vatRateId: body.vatRateId,
      vatAmount,
      withholdingRateId: body.withholdingRateId,
      withholdingAmount,
      netAmount,
      totalAmount: netAmount.plus(vatAmount).minus(withholdingAmount),
      notes: body.notes,
      lines: lines.map(({ service: _, ...line }, index) => ({ ...line, lineNo: index + 1 })),
    };
  }

  private async receiptLines(
    tx: Tx,
    vendorId: string,
    businessUnitId: string,
    inputs: SaveInvoiceDto['receipts'],
  ) {
    const ids = inputs.map(({ receiptId }) => receiptId);
    if (new Set(ids).size < ids.length) {
      throw invalid('LINE_DUPLICATE', 'Satu penerimaan cukup satu baris');
    }
    const found = await receiptBilling(tx, ids);
    return inputs.map(({ receiptId, qty, unitPrice }) => {
      const receipt = found.find(({ id }) => id === receiptId);
      if (receipt?.vendorId !== vendorId || receipt.businessUnitId !== businessUnitId) {
        throw invalid('RECEIPT_UNKNOWN', 'Pilih penerimaan dari vendor dan BU yang sama');
      }
      const service = receipt.kind === 'SERVICE';
      return {
        goodsReceiptLineId: service ? null : receiptId,
        serviceReceiptId: service ? receiptId : null,
        qty: new Decimal(qty),
        unitPrice: new Decimal(unitPrice),
        amount: lineAmount(qty, unitPrice),
        service,
      };
    });
  }

  private async expenseLines(tx: Tx, inputs: SaveInvoiceDto['expenses']) {
    const lines = [];
    for (const { accountId, departmentId, description, qty, unitPrice } of inputs) {
      await this.records.requireActive(tx, 'account', accountId);
      if (departmentId) await this.records.requireActive(tx, 'department', departmentId);
      const { type } = await tx.account.findUniqueOrThrow({ where: { id: accountId } });
      if (type !== 'EXPENSE') {
        throw invalid('ACCOUNT_NOT_EXPENSE', 'Faktur tanpa PO hanya untuk akun beban');
      }
      lines.push({
        accountId,
        departmentId,
        description,
        qty: new Decimal(qty),
        unitPrice: new Decimal(unitPrice),
        amount: lineAmount(qty, unitPrice),
        service: true,
      });
    }
    return lines;
  }

  /** PO-nya dikunci seperti saat penerimaan dan retur, jadi yang belum difaktur tidak berubah. */
  private async lockOrders(tx: Tx, id: string): Promise<void> {
    await tx.$queryRaw`
      select id from procurement.purchase_order where id in (
        select b.order_id from finance.vendor_invoice_line l
          join procurement.receipt_billing b
            on b.id = coalesce(l.goods_receipt_line_id, l.service_receipt_id)
         where l.vendor_invoice_id = ${id}::uuid)
       order by id for update`;
  }

  private read(tx: Tx, id: string): Promise<Full> {
    return tx.vendorInvoice.findUniqueOrThrow({ where: { id }, select: full });
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<Full> {
    await this.documents.lock(tx, 'vendor_invoice', id, version);
    const row = await this.read(tx, id);
    assertCanActIn(ctx, row.businessUnitId);
    return row;
  }
}

const CANCELLABLE: readonly string[] = [...EDITABLE, 'POSTED'];

const receiptsFor = (tx: Tx, { lines }: Full) =>
  receiptBilling(
    tx,
    lines.flatMap((line) => line.goodsReceiptLineId ?? line.serviceReceiptId ?? []),
  );

const openQtyOf = ({ qty, billedQty, pendingQty }: ReceiptBilling): Amount =>
  qty.minus(billedQty).minus(pendingQty);

/** Yang belum difaktur, tanpa menghitung faktur ini sendiri. */
const openFor = (row: Full, line: Full['lines'][number], receipt: ReceiptBilling): Amount =>
  openQtyOf(receipt).plus(row.status === 'SUBMITTED' ? line.qty : ZERO);

async function itemsOf(tx: Tx, rows: ReceiptBilling[]) {
  const items = await tx.item.findMany({
    where: { id: { in: rows.map(({ itemId }) => itemId) } },
    ...stockItem,
  });
  return new Map(items.map((item) => [item.id, toStockItem(item)]));
}

/** Pajak dari tarif di master. Yang tertulis di faktur boleh berbeda sebatas pembulatan. */
async function taxOf(
  tx: Tx,
  kind: TaxKind,
  rateId: string | null,
  written: string | null,
  base: Amount,
): Promise<Amount> {
  if (!rateId) {
    if (written && Number(written) > 0) {
      throw invalid('TAX_RATE_REQUIRED', 'Pilih tarif pajaknya');
    }
    return ZERO;
  }
  const rate = await tx.taxRate.findUnique({ where: { id: rateId } });
  if (!rate?.active || rate.kind !== kind) {
    throw invalid('TAX_RATE_INVALID', 'Tarif pajak tidak dikenal, nonaktif, atau bukan jenisnya');
  }
  if (base.isZero()) {
    throw invalid('TAX_NOT_APPLICABLE', 'PPh dipotong dari jasa, dan faktur ini tidak memuat jasa');
  }
  const computed = base.times(rate.rate).dividedBy(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  if (written === null) return computed;
  if (computed.minus(written).abs().greaterThan(TAX_ROUNDING)) {
    throw invalid(
      'TAX_MISMATCH',
      `${rate.name} seharusnya sekitar ${rupiah(computed)}, tetapi tertulis ${rupiah(new Decimal(written))}`,
    );
  }
  return new Decimal(written);
}

/** Nomor yang sama tetap terbaca sama walau beda spasi atau huruf besar. */
async function assertUnique(
  tx: Tx,
  { vendorId, vendorInvoiceNo }: SaveInvoiceDto,
  id: string | null = null,
): Promise<void> {
  const [same] = await tx.$queryRaw<{ invoiceNo: string }[]>`
    select invoice_no as "invoiceNo" from finance.vendor_invoice
     where vendor_id = ${vendorId}::uuid and status <> 'CANCELLED' and id is distinct from ${id}::uuid
       and upper(regexp_replace(vendor_invoice_no, '\\s', '', 'g'))
         = upper(regexp_replace(${vendorInvoiceNo}, '\\s', '', 'g'))`;
  if (same) {
    throw new ConflictException({
      code: 'INVOICE_DUPLICATE',
      message: `Faktur ${vendorInvoiceNo} dari vendor ini sudah dicatat sebagai ${same.invoiceNo}`,
    });
  }
}

function commandsFor(ctx: ActorContext, { status, businessUnitId }: Full): InvoiceCommand[] {
  const manages =
    permissionsOf(ctx.roles).includes('payable.manage') && ctx.buIds.includes(businessUnitId);
  if (!manages) return [];
  if (EDITABLE.includes(status)) return ['update', 'submit', 'cancel'];
  if (status === 'SUBMITTED') return ['withdraw'];
  return status === 'POSTED' ? ['cancel'] : [];
}

async function balanceDto(tx: Tx, { id, status }: Full): Promise<InvoiceBalanceDto | null> {
  if (status !== 'POSTED') return null;
  const [balance] = await balancesOf(tx, [id]);
  const { paid, applied, pending, outstanding } = balance!;
  return {
    paid: paid.toFixed(2),
    applied: applied.toFixed(2),
    pending: pending.toFixed(2),
    outstanding: outstanding.toFixed(2),
  };
}

const toTax = (rate: Full['vatRate'], amount: Amount) =>
  rate && {
    rate: { id: rate.id, code: rate.code, name: rate.name },
    pct: rate.rate.toFixed(),
    amount: amount.toFixed(2),
  };

const toRow = (row: Row): InvoiceRowDto => ({
  id: row.id,
  invoiceNo: row.invoiceNo,
  kind: row.kind as InvoiceKind,
  status: row.status as InvoiceStatus,
  vendor: row.vendor,
  businessUnit: row.businessUnit,
  vendorInvoiceNo: row.vendorInvoiceNo,
  invoiceDate: isoDate(row.invoiceDate),
  dueDate: isoDate(row.dueDate),
  totalAmount: row.totalAmount.toFixed(2),
});

const sumOf = (lines: { amount: Amount }[]): Amount =>
  lines.reduce((total, { amount }) => total.plus(amount), ZERO);

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

const local = (value: Amount) => value.toFixed().replace('.', ',');

const rupiah = (amount: Amount) =>
  `Rp${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(amount.toNumber())}`;

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
