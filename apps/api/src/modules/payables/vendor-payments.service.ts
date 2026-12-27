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
import { JournalService } from '../finance/journal.service.js';
import { PostingRules } from '../finance/posting-rules.service.js';
import { reference } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { MasterRecords } from '../master-data/master-records.service.js';
import { balancesOf, lockInvoices } from './invoice-balances.js';
import { SignedLines } from './signed-lines.js';
import type { PaymentStatus } from './vendor-invoices.dto.js';
import type {
  ApplyAdvanceDto,
  ListPaymentsQuery,
  OpenAdvanceDto,
  PayableInvoiceDto,
  PaymentCommand,
  PaymentDetailDto,
  PaymentKind,
  PaymentPageDto,
  PaymentReasonDto,
  PaymentRowDto,
  PayVendorDto,
  SaveVendorPaymentDto,
  UpdateVendorPaymentDto,
  VendorFilterQuery,
} from './vendor-payments.dto.js';

type Amount = InstanceType<typeof Decimal>;

const ZERO = new Decimal(0);
const SOURCE = 'VENDOR_PAYMENT';

const summary = {
  id: true,
  paymentNo: true,
  kind: true,
  status: true,
  vendor: reference,
  businessUnit: reference,
  bankAccount: reference,
  amount: true,
  paymentDate: true,
} as const satisfies Prisma.VendorPaymentSelect;

const full = {
  ...summary,
  vendorId: true,
  businessUnitId: true,
  bankAccount: { select: { ...reference.select, accountId: true, active: true } },
  orderId: true,
  order: { select: { id: true, poNo: true } },
  reference: true,
  notes: true,
  contraAccountId: true,
  journal: { select: { id: true, journalNo: true } },
  createdAt: true,
  creator: { select: { displayName: true } },
  version: true,
  lines: {
    include: {
      vendorInvoice: {
        select: {
          invoiceNo: true,
          vendorInvoiceNo: true,
          dueDate: true,
          status: true,
          payableAccountId: true,
        },
      },
    },
    orderBy: { id: 'asc' },
  },
  applications: { where: { status: 'POSTED' } },
} as const satisfies Prisma.VendorPaymentSelect;

type Row = Prisma.VendorPaymentGetPayload<{ select: typeof summary }>;
type Full = Prisma.VendorPaymentGetPayload<{ select: typeof full }>;

/** Pembayaran faktur dan uang muka vendor (REQ-22.6, REQ-22.7). */
@Injectable()
export class VendorPayments implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
    @Inject(PostingRules) private readonly rules: PostingRules,
  ) {}

  onModuleInit(): void {
    const setStatus = async (tx: Tx, id: string, status: PaymentStatus) => {
      await tx.vendorPayment.update({
        where: { id, status: 'SUBMITTED' },
        data: { status, version: { increment: 1 } },
      });
    };
    this.approvals.register('VP', {
      onApproved: (tx, _, { docId }) => setStatus(tx, docId, 'APPROVED'),
      onRejected: (tx, _, { docId }) => setStatus(tx, docId, 'REJECTED'),
      onWithdrawn: (tx, _, { docId }) => setStatus(tx, docId, 'DRAFT'),
    });
  }

  async list(tx: Tx, ctx: ActorContext, query: ListPaymentsQuery): Promise<PaymentPageDto> {
    const { search, status, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.VendorPaymentWhereInput = {
      businessUnitId: readableBusinessUnits(ctx),
      ...(status && { status }),
      ...(search && {
        OR: [
          { paymentNo: contains },
          { reference: contains },
          { vendor: { name: contains } },
          { lines: { some: { vendorInvoice: { vendorInvoiceNo: contains } } } },
        ],
      }),
    };
    const rows = await tx.vendorPayment.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.vendorPayment.count({ where }) };
  }

  /** Faktur yang masih bisa dibayar, dari yang paling dulu jatuh tempo. */
  async payable(
    tx: Tx,
    ctx: ActorContext,
    { vendorId, businessUnitId }: VendorFilterQuery,
  ): Promise<PayableInvoiceDto[]> {
    const open = await tx.$queryRaw<{ id: string; payable: Amount }[]>`
      select vendor_invoice_id as id, outstanding - pending as payable
        from finance.vendor_invoice_balance where outstanding > pending`;
    const rows = await tx.vendorInvoice.findMany({
      where: {
        AND: [
          { businessUnitId: readableBusinessUnits(ctx) },
          businessUnitId ? { businessUnitId } : {},
        ],
        ...(vendorId && { vendorId }),
        id: { in: open.map(({ id }) => id) },
      },
      select: {
        id: true,
        invoiceNo: true,
        vendorInvoiceNo: true,
        vendor: reference,
        businessUnit: reference,
        dueDate: true,
      },
      orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
      take: 500,
    });
    return rows.map((row) => ({
      ...row,
      dueDate: isoDate(row.dueDate),
      payable: open.find(({ id }) => id === row.id)!.payable.toFixed(2),
    }));
  }

  async openAdvances(
    tx: Tx,
    ctx: ActorContext,
    { vendorId, businessUnitId }: VendorFilterQuery,
  ): Promise<OpenAdvanceDto[]> {
    const rows = await tx.vendorPayment.findMany({
      where: {
        kind: 'ADVANCE',
        status: 'PAID',
        AND: [
          { businessUnitId: readableBusinessUnits(ctx) },
          businessUnitId ? { businessUnitId } : {},
        ],
        ...(vendorId && { vendorId }),
      },
      select: full,
      orderBy: { id: 'asc' },
    });
    return rows
      .filter((row) => !remainingOf(row).isZero())
      .map((row) => ({
        id: row.id,
        paymentNo: row.paymentNo,
        paymentDate: isoDate(row.paymentDate!),
        vendor: row.vendor,
        businessUnit: row.businessUnit,
        amount: row.amount.toFixed(2),
        remaining: remainingOf(row).toFixed(2),
      }));
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<PaymentDetailDto> {
    const row = await tx.vendorPayment.findFirst({
      where: { id, businessUnitId: readableBusinessUnits(ctx) },
      select: full,
    });
    if (!row) throw documentNotFound();
    const balances = await balancesOf(tx, invoiceIdsOf(row));
    const decidableStepId = await this.approvals.decidableStepOf(tx, ctx, id);
    return {
      ...toRow(row),
      order: row.order && { id: row.order.id, docNo: row.order.poNo },
      reference: row.reference,
      notes: row.notes,
      lines: row.lines.map(({ vendorInvoiceId, vendorInvoice, amount }) => ({
        invoice: { id: vendorInvoiceId, docNo: vendorInvoice.invoiceNo },
        vendorInvoiceNo: vendorInvoice.vendorInvoiceNo,
        dueDate: isoDate(vendorInvoice.dueDate),
        outstanding: (
          balances.find((balance) => balance.id === vendorInvoiceId)?.outstanding ?? ZERO
        ).toFixed(2),
        amount: amount.toFixed(2),
      })),
      remaining:
        row.kind === 'ADVANCE' && row.status === 'PAID' ? remainingOf(row).toFixed(2) : null,
      journal: row.journal && { id: row.journal.id, docNo: row.journal.journalNo },
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      version: row.version,
      // Yang diminta memutuskan bukan pengajunya, jadi tidak bisa menarik.
      commands: decidableStepId ? [] : commandsFor(ctx, row),
      decidableStepId,
      approvals: await this.approvals.history(tx, 'VP', id),
    };
  }

  async create(tx: Tx, ctx: ActorContext, body: SaveVendorPaymentDto): Promise<CreatedDocumentDto> {
    assertCanActIn(ctx, body.businessUnitId);
    const { lines, ...data } = await this.contentOf(tx, body);
    const paymentNo = await this.documents.nextNumber(tx, ctx, 'VP', body.businessUnitId);
    const { organizationId } = ctx;
    const { id } = await tx.vendorPayment.create({
      data: { ...data, organizationId, paymentNo, createdBy: ctx.userId },
      select: { id: true },
    });
    await tx.vendorPaymentLine.createMany({
      data: lines.map((line) => ({ ...line, organizationId, vendorPaymentId: id })),
    });
    await this.documents.record(tx, ctx, 'vendor_payment', 'created', id, { paymentNo });
    return { id, docNo: paymentNo };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, ...body }: UpdateVendorPaymentDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertEditable(row.status);
    assertCanActIn(ctx, body.businessUnitId);
    const { lines, ...data } = await this.contentOf(tx, body);
    if (data.kind !== row.kind) {
      throw invalid('KIND_FIXED', 'Pembayaran faktur dan uang muka tidak bisa ditukar');
    }
    const { organizationId } = ctx;
    await tx.vendorPaymentLine.deleteMany({ where: { vendorPaymentId: id } });
    await tx.vendorPaymentLine.createMany({
      data: lines.map((line) => ({ ...line, organizationId, vendorPaymentId: id })),
    });
    await tx.vendorPayment.update({
      where: { id },
      data: { ...data, version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'vendor_payment', 'updated', id);
  }

  /** Disetujui Finance lain, ditambah Direktur di atas batas nilainya (K-21). */
  async submit(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertEditable(row.status);
    await this.records.requireActive(tx, 'bank_account', row.bankAccount.id);
    await assertPayable(tx, row);
    if (row.orderId) await assertWithinOrder(tx, row, row.orderId);
    await this.approvals.submit(tx, ctx, {
      docType: 'VP',
      docId: id,
      docNo: row.paymentNo,
      title: `${row.kind === 'ADVANCE' ? 'Uang muka' : 'Pembayaran'} ${row.vendor.name}`,
      amount: row.amount.toFixed(),
      businessUnitId: row.businessUnitId,
      steps: [
        { role: 'FINANCE' },
        ...(needsDirector(row.amount) ? [{ role: 'DIRECTOR' } as const] : []),
      ],
    });
    await this.setStatus(tx, id, 'SUBMITTED');
  }

  withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'VP', id);
  }

  /** Dicatat saat uangnya sudah keluar dari rekening. */
  async pay(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, paymentDate, reference: proof }: PayVendorDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (row.status !== 'APPROVED') throw wrongStatus('Pembayaran ini belum disetujui');
    if (paymentDate > (await today(tx))) {
      throw invalid('DATE_IN_FUTURE', 'Tanggal bayar tidak boleh lebih dari hari ini');
    }
    const { businessUnitId } = row;
    const lines = new SignedLines();
    for (const { vendorInvoice, amount } of row.lines) {
      lines.add(vendorInvoice.payableAccountId!, { businessUnitId }, amount);
    }
    const contraAccountId =
      row.kind === 'ADVANCE'
        ? await this.rules.accountFor(tx, { purpose: 'VENDOR_ADVANCE', businessUnitId })
        : row.lines[0]!.vendorInvoice.payableAccountId!;
    if (row.kind === 'ADVANCE') lines.add(contraAccountId, { businessUnitId }, row.amount);
    lines.add(row.bankAccount.accountId, { businessUnitId }, row.amount.negated());
    const journal = await this.journals.post(tx, ctx, {
      journalDate: paymentDate,
      businessUnitId,
      description: `${row.kind === 'ADVANCE' ? 'Uang muka' : 'Pembayaran'} ${row.paymentNo}, ${row.vendor.name}`,
      source: { type: SOURCE, id },
      lines: lines.toInput(),
    });
    await tx.vendorPayment.update({
      where: { id },
      data: {
        status: 'PAID',
        paymentDate: new Date(paymentDate),
        reference: proof,
        contraAccountId,
        journalId: journal.id,
        version: { increment: 1 },
      },
    });
    await this.documents.record(tx, ctx, 'vendor_payment', 'paid', id, { reference: proof });
  }

  /** Yang sudah dibayar dibalik jurnalnya, misalnya transfer yang ditolak bank. */
  async cancel(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, reason }: PaymentReasonDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (!CANCELLABLE.includes(row.status)) {
      throw wrongStatus('Pembayaran ini tidak bisa dibatalkan sekarang');
    }
    if (row.applications.length > 0) {
      throw wrongStatus('Uang muka ini sudah dipotong dari faktur. Batalkan dulu potongannya.');
    }
    if (row.status === 'PAID') {
      await this.journals.reverse(tx, ctx, row.journal!.id, {
        journalDate: await today(tx),
        description: `Pembatalan ${row.paymentNo}: ${reason}`.slice(0, 200),
      });
    }
    await this.setStatus(tx, id, 'CANCELLED');
    await this.documents.record(tx, ctx, 'vendor_payment', 'cancelled', id, { reason });
  }

  /** Memotong uang muka dari faktur vendor yang sama. Tidak ada uang keluar, jadi tanpa approval. */
  async apply(
    tx: Tx,
    ctx: ActorContext,
    invoiceId: string,
    { version, paymentId, amount, applicationDate }: ApplyAdvanceDto,
  ): Promise<void> {
    // Urutannya sama dengan pembayaran: dokumen uang keluar dulu, lalu fakturnya.
    const found = await tx.vendorPayment.findUnique({
      where: { id: paymentId },
      select: { version: true },
    });
    if (!found) throw documentNotFound();
    const advance = await this.lock(tx, ctx, paymentId, found.version);
    await this.documents.lock(tx, 'vendor_invoice', invoiceId, version);
    const invoice = await tx.vendorInvoice.findUniqueOrThrow({ where: { id: invoiceId } });
    if (advance.kind !== 'ADVANCE' || advance.status !== 'PAID') {
      throw wrongStatus('Uang muka ini belum dibayar');
    }
    if (
      invoice.vendorId !== advance.vendorId ||
      invoice.businessUnitId !== advance.businessUnitId
    ) {
      throw invalid('ADVANCE_UNKNOWN', 'Pilih uang muka dari vendor dan BU yang sama');
    }
    if (
      applicationDate > (await today(tx)) ||
      applicationDate < isoDate(advance.paymentDate!) ||
      applicationDate < isoDate(invoice.postingDate)
    ) {
      throw invalid(
        'DATES_INVALID',
        'Tanggal potong tidak boleh sebelum uang muka dan fakturnya dibukukan, atau sesudah hari ini',
      );
    }
    if (remainingOf(advance).lessThan(amount)) {
      throw new ConflictException({
        code: 'ADVANCE_EXCEEDED',
        message: `Sisa uang muka ${advance.paymentNo} ${rupiah(remainingOf(advance))}`,
      });
    }
    await assertOutstanding(tx, [{ id: invoiceId, no: invoice.invoiceNo, amount }]);
    const { businessUnitId } = invoice;
    const id = crypto.randomUUID();
    const journal = await this.journals.post(tx, ctx, {
      journalDate: applicationDate,
      businessUnitId,
      description: `Uang muka ${advance.paymentNo} dipotong dari ${invoice.invoiceNo}`,
      source: { type: 'ADVANCE_APPLICATION', id },
      lines: [
        { accountId: invoice.payableAccountId!, businessUnitId, debit: amount, credit: '0' },
        { accountId: advance.contraAccountId!, businessUnitId, debit: '0', credit: amount },
      ],
    });
    await tx.advanceApplication.create({
      data: {
        id,
        organizationId: ctx.organizationId,
        vendorPaymentId: paymentId,
        vendorInvoiceId: invoiceId,
        amount,
        applicationDate: new Date(applicationDate),
        journalId: journal.id,
        createdBy: ctx.userId,
      },
    });
    await this.touch(tx, paymentId, invoiceId);
    await this.documents.record(tx, ctx, 'vendor_invoice', 'advance_applied', invoiceId, {
      paymentNo: advance.paymentNo,
      amount,
    });
  }

  async cancelApplication(
    tx: Tx,
    ctx: ActorContext,
    invoiceId: string,
    applicationId: string,
    { version, reason }: PaymentReasonDto,
  ): Promise<void> {
    const found = await tx.advanceApplication.findFirst({
      where: { id: applicationId, vendorInvoiceId: invoiceId },
      select: { vendorPayment: { select: { id: true, version: true } } },
    });
    if (!found) throw documentNotFound();
    const { id: paymentId, version: paymentVersion } = found.vendorPayment;
    const advance = await this.lock(tx, ctx, paymentId, paymentVersion);
    await this.documents.lock(tx, 'vendor_invoice', invoiceId, version);
    const row = advance.applications.find(({ id }) => id === applicationId);
    if (!row) throw wrongStatus('Potongan ini sudah dibatalkan');
    await this.journals.reverse(tx, ctx, row.journalId, {
      journalDate: await today(tx),
      description: `Pembatalan potongan ${advance.paymentNo}: ${reason}`.slice(0, 200),
    });
    await tx.advanceApplication.update({
      where: { id: applicationId },
      data: { status: 'CANCELLED', version: { increment: 1 } },
    });
    await this.touch(tx, paymentId, invoiceId);
    await this.documents.record(tx, ctx, 'vendor_invoice', 'advance_cancelled', invoiceId, {
      paymentNo: advance.paymentNo,
      reason,
    });
  }

  private async contentOf(tx: Tx, body: SaveVendorPaymentDto) {
    const { vendorId, businessUnitId, bankAccountId, invoices, advanceAmount, orderId } = body;
    if (invoices.length > 0 === (advanceAmount !== null)) {
      throw invalid('LINES_REQUIRED', 'Pilih faktur yang dibayar, atau isi nilai uang muka');
    }
    await this.records.requireActive(tx, 'vendor', vendorId);
    await this.records.requireActive(tx, 'bank_account', bankAccountId);
    const header = { vendorId, businessUnitId, bankAccountId, notes: body.notes };
    if (advanceAmount !== null) {
      if (orderId) {
        const order = await tx.purchaseOrder.findFirst({
          where: { id: orderId, vendorId, warehouse: { businessUnitId } },
        });
        if (!order) throw invalid('ORDER_UNKNOWN', 'Pilih PO dari vendor dan BU yang sama');
      }
      const kind: PaymentKind = 'ADVANCE';
      return { ...header, kind, orderId, amount: new Decimal(advanceAmount), lines: [] };
    }
    const ids = invoices.map(({ invoiceId }) => invoiceId);
    if (new Set(ids).size < ids.length) {
      throw invalid('LINE_DUPLICATE', 'Satu faktur cukup satu baris');
    }
    const found = await tx.vendorInvoice.count({
      where: { id: { in: ids }, vendorId, businessUnitId, status: 'POSTED' },
    });
    if (found < ids.length) {
      throw invalid(
        'INVOICE_UNKNOWN',
        'Pilih faktur yang sudah dibukukan dari vendor dan BU yang sama',
      );
    }
    const kind: PaymentKind = 'INVOICE';
    return {
      ...header,
      kind,
      orderId: null,
      amount: totalOf(invoices.map(({ amount }) => new Decimal(amount))),
      lines: invoices.map(({ invoiceId, amount }) => ({ vendorInvoiceId: invoiceId, amount })),
    };
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<Full> {
    await this.documents.lock(tx, 'vendor_payment', id, version);
    const row = await tx.vendorPayment.findUniqueOrThrow({ where: { id }, select: full });
    assertCanActIn(ctx, row.businessUnitId);
    return row;
  }

  private async setStatus(tx: Tx, id: string, status: PaymentStatus): Promise<void> {
    await tx.vendorPayment.update({
      where: { id },
      data: { status, version: { increment: 1 } },
    });
  }

  private async touch(tx: Tx, paymentId: string, invoiceId: string): Promise<void> {
    const data = { version: { increment: 1 } };
    await tx.vendorPayment.update({ where: { id: paymentId }, data });
    await tx.vendorInvoice.update({ where: { id: invoiceId }, data });
  }
}

const CANCELLABLE: readonly string[] = [...EDITABLE, 'APPROVED', 'PAID'];

const invoiceIdsOf = ({ lines }: Full) => lines.map(({ vendorInvoiceId }) => vendorInvoiceId);

const remainingOf = ({ amount, applications }: Full): Amount =>
  applications.reduce((left, row) => left.minus(row.amount), amount);

/** Tidak lebih dari sisa utang, dikurangi yang sedang diajukan di pembayaran lain (REQ-22.6). */
async function assertPayable(tx: Tx, row: Full): Promise<void> {
  await lockInvoices(tx, invoiceIdsOf(row));
  await assertOutstanding(
    tx,
    row.lines.map(({ vendorInvoiceId, vendorInvoice, amount }) => ({
      id: vendorInvoiceId,
      no: vendorInvoice.invoiceNo,
      amount: amount.toFixed(),
    })),
  );
}

async function assertOutstanding(
  tx: Tx,
  wanted: { id: string; no: string; amount: string }[],
): Promise<void> {
  const balances = await balancesOf(
    tx,
    wanted.map(({ id }) => id),
  );
  for (const { id, no, amount } of wanted) {
    const balance = balances.find((row) => row.id === id);
    const left = balance ? balance.outstanding.minus(balance.pending) : ZERO;
    if (left.lessThan(amount)) {
      throw new ConflictException({
        code: 'PAYMENT_EXCEEDS',
        message: `Sisa ${no} yang bisa dibayar ${rupiah(left)}`,
      });
    }
  }
}

/** Jumlah uang muka satu PO tidak lebih dari nilai PO-nya. */
async function assertWithinOrder(tx: Tx, row: Full, orderId: string): Promise<void> {
  const [order] = await tx.$queryRaw<{ poNo: string; status: string }[]>`
    select po_no as "poNo", status from procurement.purchase_order
     where id = ${orderId}::uuid for update`;
  if (order!.status !== 'APPROVED') {
    throw wrongStatus('Uang muka hanya untuk PO yang disetujui dan belum selesai');
  }
  const lines = await tx.purchaseOrderLine.findMany({ where: { orderId } });
  const { _sum: sum } = await tx.vendorPayment.aggregate({
    where: { orderId, status: { in: ['SUBMITTED', 'APPROVED', 'PAID'] } },
    _sum: { amount: true },
  });
  const left = totalOf(lines.map(({ qty, unitPrice }) => lineAmount(qty, unitPrice))).minus(
    sum.amount ?? 0,
  );
  if (left.lessThan(row.amount)) {
    throw new ConflictException({
      code: 'ADVANCE_EXCEEDS_ORDER',
      message: `Uang muka untuk ${order!.poNo} paling banyak ${rupiah(left)}`,
    });
  }
}

function commandsFor(ctx: ActorContext, { status, businessUnitId, ...row }: Full) {
  const manages =
    permissionsOf(ctx.roles).includes('payable.manage') && ctx.buIds.includes(businessUnitId);
  if (!manages) return [];
  const commands: PaymentCommand[] = [];
  if (EDITABLE.includes(status)) commands.push('update', 'submit', 'cancel');
  if (status === 'SUBMITTED') commands.push('withdraw');
  if (status === 'APPROVED') commands.push('pay', 'cancel');
  if (status === 'PAID' && row.applications.length === 0) commands.push('cancel');
  return commands;
}

const toRow = (row: Row): PaymentRowDto => ({
  id: row.id,
  paymentNo: row.paymentNo,
  kind: row.kind as PaymentKind,
  status: row.status as PaymentStatus,
  vendor: row.vendor,
  businessUnit: row.businessUnit,
  bankAccount: { id: row.bankAccount.id, code: row.bankAccount.code, name: row.bankAccount.name },
  amount: row.amount.toFixed(2),
  paymentDate: row.paymentDate && isoDate(row.paymentDate),
});

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

const rupiah = (amount: Amount) =>
  `Rp${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(amount.toNumber())}`;

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
