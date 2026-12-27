import { randomUUIDv7 } from 'node:crypto';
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
import { rupiah } from '../../platform/money/amounts.js';
import { JournalService } from '../finance/journal.service.js';
import { PostingRules } from '../finance/posting-rules.service.js';
import { SignedLines } from '../finance/signed-lines.js';
import { taxLimitOf } from '../finance/tax-amount.js';
import { reference } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { MasterRecords } from '../master-data/master-records.service.js';
import type { CustomerInvoiceStatus } from './customer-invoices.dto.js';
import type {
  CustomerAllocateReceiptDto,
  AllocationInput,
  CustomerCreateReceiptDto,
  CustomerFilterQuery,
  ListCustomerReceiptsQuery,
  CustomerReceiptCommand,
  CustomerReceiptDetailDto,
  CustomerReceiptPageDto,
  CustomerReceiptReasonDto,
  CustomerReceiptRowDto,
  ReceivableInvoiceDto,
} from './customer-receipts.dto.js';

type Amount = InstanceType<typeof Decimal>;

const full = {
  id: true,
  receiptNo: true,
  status: true,
  customerId: true,
  customer: reference,
  businessUnitId: true,
  businessUnit: reference,
  bankAccount: reference,
  receiptDate: true,
  reference: true,
  amount: true,
  advanceAccountId: true,
  notes: true,
  journalId: true,
  journal: { select: { id: true, journalNo: true } },
  createdAt: true,
  creator: { select: { displayName: true } },
  version: true,
  allocations: {
    where: { status: 'POSTED' },
    include: {
      customerInvoice: { select: { invoiceNo: true } },
      journal: { select: { journalNo: true } },
    },
    orderBy: { id: 'asc' },
  },
} as const satisfies Prisma.CustomerReceiptSelect;

type Row = Prisma.CustomerReceiptGetPayload<{ select: typeof full }>;
type Allocation = Row['allocations'][number];

/**
 * Uang masuk dari customer (REQ-23.2). Seluruhnya dicatat sebagai uang muka, lalu setiap alokasi
 * memindahkannya ke piutang satu faktur. Alokasi bisa menyusul, juga untuk bukti potong PPh yang
 * datang belakangan.
 */
@Injectable()
export class CustomerReceipts {
  constructor(
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
    @Inject(PostingRules) private readonly rules: PostingRules,
  ) {}

  async list(
    tx: Tx,
    ctx: ActorContext,
    query: ListCustomerReceiptsQuery,
  ): Promise<CustomerReceiptPageDto> {
    const { search, status, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.CustomerReceiptWhereInput = {
      businessUnitId: readableBusinessUnits(ctx),
      ...(status && { status }),
      ...(search && {
        OR: [
          { receiptNo: contains },
          { reference: contains },
          { customer: { name: contains } },
          { allocations: { some: { customerInvoice: { invoiceNo: contains } } } },
        ],
      }),
    };
    const rows = await tx.customerReceipt.findMany({
      where,
      select: full,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.customerReceipt.count({ where }) };
  }

  /** Faktur yang belum lunas, dari yang paling dulu jatuh tempo. */
  async receivable(
    tx: Tx,
    ctx: ActorContext,
    { customerId, businessUnitId }: CustomerFilterQuery,
  ): Promise<ReceivableInvoiceDto[]> {
    const open = await tx.$queryRaw<{ id: string; outstanding: Amount }[]>`
      select customer_invoice_id as id, outstanding
        from finance.customer_invoice_balance where outstanding > 0`;
    const rows = await tx.customerInvoice.findMany({
      where: {
        AND: [
          { businessUnitId: readableBusinessUnits(ctx) },
          businessUnitId ? { businessUnitId } : {},
        ],
        ...(customerId && { customerId }),
        id: { in: open.map(({ id }) => id) },
      },
      select: {
        id: true,
        invoiceNo: true,
        customer: reference,
        businessUnit: reference,
        dueDate: true,
      },
      orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
      take: 500,
    });
    return rows.map((row) => ({
      ...row,
      dueDate: isoDate(row.dueDate),
      outstanding: open.find(({ id }) => id === row.id)!.outstanding.toFixed(2),
    }));
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<CustomerReceiptDetailDto> {
    const row = await tx.customerReceipt.findFirst({
      where: { id, businessUnitId: readableBusinessUnits(ctx) },
      select: full,
    });
    if (!row) throw documentNotFound();
    return {
      ...toRow(row),
      notes: row.notes,
      journal: { id: row.journal.id, docNo: row.journal.journalNo },
      allocations: row.allocations.map((allocation) => ({
        id: allocation.id,
        invoice: {
          id: allocation.customerInvoiceId,
          docNo: allocation.customerInvoice.invoiceNo,
        },
        allocationDate: isoDate(allocation.allocationDate),
        amount: allocation.amount.toFixed(2),
        withheldAmount: allocation.withheldAmount.toFixed(2),
        withheldNo: allocation.withheldNo,
        journal: { id: allocation.journalId, docNo: allocation.journal.journalNo },
      })),
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      version: row.version,
      commands: commandsFor(ctx, row),
    };
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    { allocations, receiptDate, ...body }: CustomerCreateReceiptDto,
  ): Promise<CreatedDocumentDto> {
    const { customerId, businessUnitId, bankAccountId, amount } = body;
    assertCanActIn(ctx, businessUnitId);
    if (receiptDate > (await today(tx))) {
      throw invalid('DATE_IN_FUTURE', 'Tanggal terima tidak boleh lebih dari hari ini');
    }
    await this.records.requireActive(tx, 'customer', customerId);
    await this.records.requireActive(tx, 'bank_account', bankAccountId);
    const customer = await tx.customer.findUniqueOrThrow({ where: { id: customerId } });
    const bankAccount = await tx.bankAccount.findUniqueOrThrow({ where: { id: bankAccountId } });
    const advanceAccountId = await this.rules.accountFor(tx, {
      purpose: 'CUSTOMER_ADVANCE',
      businessUnitId,
    });
    const id = randomUUIDv7();
    const receiptNo = await this.documents.nextNumber(tx, ctx, 'RV', businessUnitId);
    const journal = await this.journals.post(tx, ctx, {
      journalDate: receiptDate,
      businessUnitId,
      description: `Penerimaan ${receiptNo}, ${customer.name}`,
      source: { type: 'CUSTOMER_RECEIPT', id },
      lines: [
        { accountId: bankAccount.accountId, businessUnitId, debit: amount, credit: '0' },
        { accountId: advanceAccountId, businessUnitId, debit: '0', credit: amount },
      ],
    });
    await tx.customerReceipt.create({
      data: {
        ...body,
        id,
        organizationId: ctx.organizationId,
        receiptNo,
        receiptDate: new Date(receiptDate),
        advanceAccountId,
        journalId: journal.id,
        createdBy: ctx.userId,
      },
    });
    await this.documents.record(tx, ctx, 'customer_receipt', 'created', id, { receiptNo });
    if (allocations.length > 0) {
      await this.allocateLines(tx, ctx, await this.read(tx, id), receiptDate, allocations);
    }
    return { id, docNo: receiptNo };
  }

  async allocate(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, allocationDate, allocations }: CustomerAllocateReceiptDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (allocationDate > (await today(tx)) || allocationDate < isoDate(row.receiptDate)) {
      throw invalid(
        'DATES_INVALID',
        'Tanggal alokasi tidak boleh sebelum uangnya diterima atau sesudah hari ini',
      );
    }
    await this.allocateLines(tx, ctx, row, allocationDate, allocations);
    await this.touch(tx, id);
  }

  async cancelAllocation(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    allocationId: string,
    { version, reason }: CustomerReceiptReasonDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    const allocation = row.allocations.find((line) => line.id === allocationId);
    if (!allocation) throw documentNotFound();
    await this.reverseAllocation(tx, ctx, row, allocation, reason);
    await this.touch(tx, id);
  }

  /** Misalnya giro ditolak. Alokasinya ikut dibatalkan, jadi fakturnya terbuka lagi. */
  async cancel(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, reason }: CustomerReceiptReasonDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    for (const allocation of row.allocations) {
      await this.reverseAllocation(tx, ctx, row, allocation, reason);
    }
    await this.journals.reverse(tx, ctx, row.journalId, {
      journalDate: await today(tx),
      description: `Batal penerimaan ${row.receiptNo}, ${row.customer.name}`,
    });
    await tx.customerReceipt.update({
      where: { id },
      data: { status: 'CANCELLED', version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'customer_receipt', 'cancelled', id, { reason });
  }

  private async allocateLines(
    tx: Tx,
    ctx: ActorContext,
    row: Row,
    allocationDate: string,
    lines: AllocationInput[],
  ): Promise<void> {
    const ids = lines.map(({ invoiceId }) => invoiceId);
    if (new Set(ids).size < ids.length) {
      throw invalid('LINE_DUPLICATE', 'Satu faktur cukup satu baris');
    }
    const used = lines.reduce((sum, { amount }) => sum.plus(amount), new Decimal(0));
    if (used.greaterThan(remainingOf(row))) {
      throw new ConflictException({
        code: 'RECEIPT_EXCEEDED',
        message: `Sisa ${row.receiptNo} yang bisa dialokasikan ${rupiah(remainingOf(row))}`,
      });
    }
    await tx.$queryRaw`
      select id from finance.customer_invoice where id = any(${ids}::uuid[]) order by id for update`;
    for (const line of lines) await this.allocateOne(tx, ctx, row, allocationDate, line);
  }

  private async allocateOne(
    tx: Tx,
    ctx: ActorContext,
    row: Row,
    allocationDate: string,
    { invoiceId, amount, withheldRateId, withheldAmount, withheldNo }: AllocationInput,
  ): Promise<void> {
    const { businessUnitId, customerId } = row;
    const invoice = await tx.customerInvoice.findUnique({ where: { id: invoiceId } });
    if (invoice?.customerId !== customerId || invoice.businessUnitId !== businessUnitId) {
      throw invalid('INVOICE_UNKNOWN', 'Pilih faktur dari customer dan BU yang sama');
    }
    const [balance] = await tx.$queryRaw<{ outstanding: Amount; withheld: Amount }[]>`
      select outstanding, withheld from finance.customer_invoice_balance
       where customer_invoice_id = ${invoiceId}::uuid`;
    if (!balance) throw wrongStatus(`Faktur ${invoice.invoiceNo} sudah dibatalkan`);
    if (allocationDate < isoDate(invoice.invoiceDate)) {
      throw invalid(
        'DATES_INVALID',
        `Tanggal alokasi tidak boleh sebelum tanggal faktur ${invoice.invoiceNo}`,
      );
    }
    const settled = new Decimal(amount).plus(withheldAmount);
    if (settled.isZero()) {
      throw invalid('AMOUNT_REQUIRED', `Isi jumlah untuk faktur ${invoice.invoiceNo}`);
    }
    if (settled.greaterThan(balance.outstanding)) {
      throw new ConflictException({
        code: 'ALLOCATION_EXCEEDS',
        message: `Sisa piutang ${invoice.invoiceNo} ${rupiah(balance.outstanding)}`,
      });
    }
    const lines = new SignedLines();
    lines.add(row.advanceAccountId, { businessUnitId }, new Decimal(amount));
    if (Number(withheldAmount) > 0) {
      const { limit, accountId } = await taxLimitOf(
        tx,
        'WITHHELD',
        withheldRateId,
        invoice.netAmount,
      );
      if (balance.withheld.plus(withheldAmount).greaterThan(limit)) {
        throw invalid(
          'TAX_MISMATCH',
          `PPh yang dipotong dari ${invoice.invoiceNo} paling banyak sekitar ${rupiah(limit)}`,
        );
      }
      lines.add(accountId, { businessUnitId }, new Decimal(withheldAmount));
    }
    lines.add(invoice.receivableAccountId, { businessUnitId }, settled.negated());
    const id = randomUUIDv7();
    const journal = await this.journals.post(tx, ctx, {
      journalDate: allocationDate,
      businessUnitId,
      description: `${row.receiptNo} untuk faktur ${invoice.invoiceNo}`,
      source: { type: 'RECEIPT_ALLOCATION', id },
      lines: lines.toInput(),
    });
    await tx.receiptAllocation.create({
      data: {
        id,
        organizationId: ctx.organizationId,
        customerReceiptId: row.id,
        customerInvoiceId: invoiceId,
        allocationDate: new Date(allocationDate),
        amount,
        withheldRateId: Number(withheldAmount) > 0 ? withheldRateId : null,
        withheldAmount,
        withheldNo,
        journalId: journal.id,
        createdBy: ctx.userId,
      },
    });
    await tx.customerInvoice.update({
      where: { id: invoiceId },
      data: { version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'customer_receipt', 'allocated', row.id, {
      invoiceNo: invoice.invoiceNo,
      amount,
      withheldAmount,
    });
  }

  private async reverseAllocation(
    tx: Tx,
    ctx: ActorContext,
    row: Row,
    { id, journalId, customerInvoiceId, customerInvoice }: Allocation,
    reason: string,
  ): Promise<void> {
    await this.journals.reverse(tx, ctx, journalId, {
      journalDate: await today(tx),
      description: `Batal ${row.receiptNo} untuk faktur ${customerInvoice.invoiceNo}`,
    });
    await tx.receiptAllocation.update({
      where: { id },
      data: { status: 'CANCELLED', version: { increment: 1 } },
    });
    await tx.customerInvoice.update({
      where: { id: customerInvoiceId },
      data: { version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'customer_receipt', 'allocation_cancelled', row.id, {
      invoiceNo: customerInvoice.invoiceNo,
      reason,
    });
  }

  private async touch(tx: Tx, id: string): Promise<void> {
    await tx.customerReceipt.update({ where: { id }, data: { version: { increment: 1 } } });
  }

  private read(tx: Tx, id: string): Promise<Row> {
    return tx.customerReceipt.findUniqueOrThrow({ where: { id }, select: full });
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<Row> {
    await this.documents.lock(tx, 'customer_receipt', id, version);
    const row = await this.read(tx, id);
    assertCanActIn(ctx, row.businessUnitId);
    if (row.status !== 'POSTED') throw wrongStatus('Penerimaan ini sudah dibatalkan');
    return row;
  }
}

const remainingOf = ({ amount, allocations }: Row): Amount =>
  allocations.reduce((left, allocation) => left.minus(allocation.amount), amount);

const commandsFor = (
  ctx: ActorContext,
  { status, businessUnitId }: Row,
): CustomerReceiptCommand[] =>
  status === 'POSTED' &&
  ctx.buIds.includes(businessUnitId) &&
  permissionsOf(ctx.roles).includes('receivable.manage')
    ? ['allocate', 'cancel']
    : [];

const toRow = (row: Row): CustomerReceiptRowDto => ({
  id: row.id,
  receiptNo: row.receiptNo,
  status: row.status as CustomerInvoiceStatus,
  customer: row.customer,
  businessUnit: row.businessUnit,
  bankAccount: row.bankAccount,
  receiptDate: isoDate(row.receiptDate),
  reference: row.reference,
  amount: row.amount.toFixed(2),
  remaining: (row.status === 'POSTED' ? remainingOf(row) : new Decimal(0)).toFixed(2),
});

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
