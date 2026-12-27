import { randomUUIDv7 } from 'node:crypto';
import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal, sql } from '../../platform/db/sql.js';
import {
  documentNotFound,
  DocumentsService,
  today,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { totalOf } from '../../platform/money/amounts.js';
import { JournalService } from '../finance/journal.service.js';
import { PostingRules } from '../finance/posting-rules.service.js';
import { SignedLines } from '../finance/signed-lines.js';
import { taxOf } from '../finance/tax-amount.js';
import { reference } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { MasterRecords } from '../master-data/master-records.service.js';
import type {
  CreditNoteStatus,
  BillableDocumentDto,
  BillingKind,
  CancelCustomerInvoiceDto,
  CreateCustomerInvoiceDto,
  CustomerInvoiceCommand,
  CustomerInvoiceDetailDto,
  CustomerInvoiceLineDto,
  CustomerInvoicePageDto,
  CustomerInvoiceRowDto,
  CustomerInvoiceStatus,
  ListCustomerInvoicesQuery,
  UpdateCustomerInvoiceDto,
} from './customer-invoices.dto.js';

type Amount = InstanceType<typeof Decimal>;

/** Satu baris `finance.billable_document`. */
interface Billable {
  kind: BillingKind;
  id: string;
  docNo: string;
  docDate: string;
  billableFrom: string | null;
  businessUnitId: string;
  customerId: string;
  projectId: string | null;
  contractId: string;
  contractNo: string;
  reference: string;
  paymentTermId: string;
  salesType: string;
  amount: Amount;
  retentionAmount: Amount;
}

const SOURCE = 'CUSTOMER_INVOICE';

const summary = {
  id: true,
  invoiceNo: true,
  kind: true,
  status: true,
  customer: reference,
  businessUnit: reference,
  taxInvoiceNo: true,
  invoiceDate: true,
  dueDate: true,
  totalAmount: true,
} as const satisfies Prisma.CustomerInvoiceSelect;

const full = {
  ...summary,
  businessUnitId: true,
  projectId: true,
  project: { select: { id: true, projectNo: true } },
  paymentTerm: reference,
  netAmount: true,
  vatRate: { select: { ...reference.select, rate: true } },
  vatAmount: true,
  retentionAmount: true,
  notes: true,
  journalId: true,
  journal: { select: { id: true, journalNo: true } },
  createdAt: true,
  creator: { select: { displayName: true } },
  version: true,
  creditNotes: {
    where: { status: { in: ['SUBMITTED', 'POSTED'] } },
    orderBy: { id: 'asc' },
  },
  receiptAllocations: {
    where: { status: 'POSTED' },
    include: { customerReceipt: { select: { receiptNo: true } } },
    orderBy: { id: 'asc' },
  },
  lines: {
    include: {
      delivery: {
        select: {
          id: true,
          deliveryNo: true,
          lines: {
            where: { amount: { gt: 0 } },
            select: {
              qtyAccepted: true,
              amount: true,
              orderLine: {
                select: {
                  description: true,
                  unitPrice: true,
                  uom: { select: { code: true } },
                },
              },
            },
            orderBy: { lineNo: 'asc' },
          },
        },
      },
      progressClaim: { select: { claimNo: true, description: true, projectId: true } },
      retainedInvoice: { select: { invoiceNo: true } },
    },
    orderBy: { lineNo: 'asc' },
  },
} as const satisfies Prisma.CustomerInvoiceSelect;

type Row = Prisma.CustomerInvoiceGetPayload<{ select: typeof summary }>;
type Full = Prisma.CustomerInvoiceGetPayload<{ select: typeof full }>;

/**
 * Faktur ke customer. Pendapatannya sudah diakui saat pengiriman (K-16) atau menurut kemajuan
 * proyek (K-17), jadi faktur hanya memindahkan yang belum ditagih menjadi piutang.
 */
@Injectable()
export class CustomerInvoices {
  constructor(
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
    @Inject(PostingRules) private readonly rules: PostingRules,
  ) {}

  /** Yang belum difaktur, dari yang paling lama. */
  async billable(tx: Tx, ctx: ActorContext): Promise<BillableDocumentDto[]> {
    const businessUnits = await tx.businessUnit.findMany({
      where: { id: readableBusinessUnits(ctx) },
      ...reference,
    });
    const rows = await billableDocuments(
      tx,
      sql`business_unit_id = any(${businessUnits.map(({ id }) => id)}::uuid[])`,
    );
    const customers = await tx.customer.findMany({
      where: { id: { in: rows.map(({ customerId }) => customerId) } },
      ...reference,
    });
    return rows.map((row) => ({
      kind: row.kind,
      id: row.id,
      docNo: row.docNo,
      docDate: row.docDate,
      billableFrom: row.billableFrom,
      customer: customers.find(({ id }) => id === row.customerId)!,
      businessUnit: businessUnits.find(({ id }) => id === row.businessUnitId)!,
      contract: { id: row.contractId, docNo: row.contractNo },
      reference: row.reference,
      paymentTermId: row.paymentTermId,
      amount: row.amount.toFixed(2),
      retentionAmount: row.retentionAmount.toFixed(2),
    }));
  }

  async list(
    tx: Tx,
    ctx: ActorContext,
    { search, status, page, pageSize }: ListCustomerInvoicesQuery,
  ): Promise<CustomerInvoicePageDto> {
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.CustomerInvoiceWhereInput = {
      businessUnitId: readableBusinessUnits(ctx),
      ...(status && { status }),
      ...(search && {
        OR: [
          { invoiceNo: contains },
          { taxInvoiceNo: contains },
          { customer: { name: contains } },
          { lines: { some: { delivery: { deliveryNo: contains } } } },
          { lines: { some: { progressClaim: { claimNo: contains } } } },
        ],
      }),
    };
    const rows = await tx.customerInvoice.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.customerInvoice.count({ where }) };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<CustomerInvoiceDetailDto> {
    const row = await tx.customerInvoice.findFirst({
      where: { id, businessUnitId: readableBusinessUnits(ctx) },
      select: full,
    });
    if (!row) throw documentNotFound();
    return {
      ...toRow(row),
      project: row.project && { id: row.project.id, docNo: row.project.projectNo },
      paymentTerm: row.paymentTerm,
      netAmount: row.netAmount.toFixed(2),
      vat: row.vatRate && {
        rate: { id: row.vatRate.id, code: row.vatRate.code, name: row.vatRate.name },
        pct: row.vatRate.rate.toFixed(),
        amount: row.vatAmount.toFixed(2),
      },
      retentionAmount: row.retentionAmount.toFixed(2),
      outstanding: (await outstandingOf(tx, id))?.toFixed(2) ?? null,
      receipts: row.receiptAllocations.map((allocation) => ({
        id: allocation.id,
        receipt: {
          id: allocation.customerReceiptId,
          docNo: allocation.customerReceipt.receiptNo,
        },
        date: isoDate(allocation.allocationDate),
        amount: allocation.amount.toFixed(2),
        withheldAmount: allocation.withheldAmount.toFixed(2),
      })),
      credits: row.creditNotes.map((note) => ({
        note: { id: note.id, docNo: note.noteNo },
        status: note.status as CreditNoteStatus,
        date: isoDate(note.creditDate),
        amount: note.totalAmount.toFixed(2),
      })),
      notes: row.notes,
      journal: { id: row.journal.id, docNo: row.journal.journalNo },
      lines: row.lines.flatMap(toLines),
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      version: row.version,
      commands: commandsFor(ctx, row),
    };
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    body: CreateCustomerInvoiceDto,
  ): Promise<CreatedDocumentDto> {
    const { kind, sourceIds, invoiceDate, paymentTermId } = body;
    // Terkunci, supaya dua faktur bersamaan tidak menagih dokumen yang sama.
    await lockSources(tx, kind, sourceIds);
    const sources = await billableDocuments(
      tx,
      sql`kind = ${kind} and id = any(${sourceIds}::uuid[])`,
    );
    const [first] = sources;
    if (!first || sources.length < sourceIds.length) {
      throw new ConflictException({
        code: 'NOT_BILLABLE',
        message: 'Ada dokumen yang sudah difaktur atau belum bisa ditagih. Muat ulang halamannya.',
      });
    }
    const { businessUnitId, customerId, projectId } = first;
    assertCanActIn(ctx, businessUnitId);
    if (
      sources.some(
        (source) =>
          source.businessUnitId !== businessUnitId ||
          source.customerId !== customerId ||
          source.projectId !== projectId,
      )
    ) {
      throw invalid('SOURCES_MIXED', 'Satu faktur hanya untuk satu customer, BU, dan proyek');
    }
    if (sources.some(({ billableFrom }) => billableFrom === null || billableFrom > invoiceDate)) {
      throw invalid(
        'NOT_DUE',
        kind === 'RETENTION'
          ? 'Retensi baru bisa ditagih setelah progresnya 100% dan masa pemeliharaannya selesai'
          : 'Tanggal faktur tidak boleh sebelum customer menerima barang atau menyetujui progresnya',
      );
    }
    if (invoiceDate > (await today(tx))) {
      throw invalid('DATE_IN_FUTURE', 'Tanggal faktur tidak boleh lebih dari hari ini');
    }
    await this.records.requireActive(tx, 'payment_term', paymentTermId);
    const netAmount = totalOf(sources.map(({ amount }) => amount));
    if (netAmount.lessThanOrEqualTo(0)) {
      throw invalid(
        'AMOUNT_REQUIRED',
        'Nilai fakturnya nol atau kurang. Gabungkan koreksi progres dengan klaim berikutnya.',
      );
    }
    const vatAmount = await taxOf(tx, 'VAT_OUTPUT', body.vatRateId, body.vatAmount, netAmount);
    const retentionAmount = totalOf(sources.map((source) => source.retentionAmount));
    const totalAmount = netAmount.plus(vatAmount);

    const id = randomUUIDv7();
    const salesTypes = new Set(sources.map(({ salesType }) => salesType));
    const invoiceNo = await this.documents.nextSalesNumber(
      tx,
      ctx,
      'INVOICE',
      salesTypes.size === 1 ? first.salesType : undefined,
    );
    const receivableAccountId = await this.rules.accountFor(tx, {
      purpose: 'RECEIVABLE',
      businessUnitId,
    });
    const retentionAccountId = retentionAmount.isZero()
      ? null
      : await this.rules.accountFor(tx, { purpose: 'RETENTION', businessUnitId });
    const lines = new SignedLines();
    lines.add(receivableAccountId, { businessUnitId }, totalAmount);
    if (retentionAccountId) lines.add(retentionAccountId, { businessUnitId }, retentionAmount);
    for (const source of sources) {
      const accountId = await this.accountToClear(tx, source);
      const cleared = source.amount.plus(source.retentionAmount);
      lines.add(accountId, { businessUnitId }, cleared.negated());
    }
    if (body.vatRateId) {
      const { accountId } = await tx.taxRate.findUniqueOrThrow({ where: { id: body.vatRateId } });
      lines.add(accountId, { businessUnitId }, vatAmount.negated());
    }
    const customer = await tx.customer.findUniqueOrThrow({ where: { id: customerId } });
    const journal = await this.journals.post(tx, ctx, {
      journalDate: invoiceDate,
      businessUnitId,
      description: `Faktur ${invoiceNo}, ${customer.name}`,
      source: { type: SOURCE, id },
      lines: lines.toInput(),
    });
    const { organizationId } = ctx;
    await tx.customerInvoice.create({
      data: {
        id,
        organizationId,
        invoiceNo,
        kind,
        customerId,
        businessUnitId,
        projectId,
        invoiceDate: new Date(invoiceDate),
        paymentTermId,
        dueDate: await dueDateOf(tx, invoiceDate, paymentTermId),
        taxInvoiceNo: body.taxInvoiceNo,
        netAmount,
        vatRateId: body.vatRateId,
        vatAmount,
        retentionAmount,
        totalAmount,
        receivableAccountId,
        retentionAccountId,
        notes: body.notes,
        journalId: journal.id,
        createdBy: ctx.userId,
      },
    });
    await tx.customerInvoiceLine.createMany({
      data: sources.map((source, index) => ({
        organizationId,
        customerInvoiceId: id,
        lineNo: index + 1,
        [SOURCE_COLUMNS[kind]]: source.id,
        amount: source.amount,
        retentionAmount: source.retentionAmount,
      })),
    });
    await this.documents.record(tx, ctx, 'customer_invoice', 'created', id, { invoiceNo });
    return { id, docNo: invoiceNo };
  }

  /** Nomor faktur pajak sering baru ada setelah fakturnya dibuat. */
  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, taxInvoiceNo, notes }: UpdateCustomerInvoiceDto,
  ): Promise<void> {
    await this.lock(tx, ctx, id, version);
    await tx.customerInvoice.update({
      where: { id },
      data: { taxInvoiceNo, notes, version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'customer_invoice', 'updated', id, { taxInvoiceNo });
  }

  async cancel(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, reason }: CancelCustomerInvoiceDto,
  ): Promise<void> {
    const found = await tx.customerInvoice.findUnique({
      where: { id },
      select: { projectId: true },
    });
    if (!found) throw documentNotFound();
    // Penutupan proyek menunggu, karena tagihannya harus lengkap.
    if (found.projectId) await this.documents.lock(tx, 'project', found.projectId);
    const row = await this.lock(tx, ctx, id, version);
    if (row.kind === 'PROGRESS') {
      const { status } = await tx.project.findUniqueOrThrow({ where: { id: row.projectId! } });
      if (status === 'CLOSED') throw wrongStatus('Proyek dari faktur ini sudah ditutup');
      const retention = await tx.customerInvoiceLine.findFirst({
        where: { retainedInvoiceId: id, active: true },
        select: { customerInvoice: { select: { invoiceNo: true } } },
      });
      if (retention) {
        throw wrongStatus(
          `Batalkan dulu faktur retensinya, ${retention.customerInvoice.invoiceNo}`,
        );
      }
    }
    if (row.creditNotes.length > 0) {
      throw wrongStatus(`Batalkan dulu nota kredit ${row.creditNotes[0]!.noteNo}`);
    }
    if (row.receiptAllocations.length > 0) {
      throw wrongStatus('Faktur ini sudah dibayar. Batalkan dulu alokasi pembayarannya.');
    }
    await this.journals.reverse(tx, ctx, row.journalId, {
      journalDate: await today(tx),
      description: `Batal faktur ${row.invoiceNo}, ${row.customer.name}`,
    });
    await tx.customerInvoiceLine.updateMany({
      where: { customerInvoiceId: id },
      data: { active: false },
    });
    await tx.customerInvoice.update({
      where: { id },
      data: { status: 'CANCELLED', version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'customer_invoice', 'cancelled', id, { reason });
  }

  /** Akun yang didebit saat sumbernya diakui, supaya saldonya habis di akun yang sama. */
  private async accountToClear(tx: Tx, { kind, id, businessUnitId }: Billable): Promise<string> {
    if (kind === 'PROGRESS') {
      return this.rules.accountFor(tx, { purpose: 'CONTRACT_BALANCE', businessUnitId });
    }
    if (kind === 'RETENTION') {
      const invoice = await tx.customerInvoice.findUniqueOrThrow({ where: { id } });
      return invoice.retentionAccountId!;
    }
    const { journal } = await tx.delivery.findUniqueOrThrow({
      where: { id },
      select: { journal: { select: { lines: { where: { debit: { gt: 0 } } } } } },
    });
    return journal!.lines[0]!.accountId;
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<Full> {
    await this.documents.lock(tx, 'customer_invoice', id, version);
    const row = await tx.customerInvoice.findUniqueOrThrow({ where: { id }, select: full });
    assertCanActIn(ctx, row.businessUnitId);
    if (row.status !== 'POSTED') throw wrongStatus('Faktur ini sudah dibatalkan');
    return row;
  }
}

const SOURCE_COLUMNS = {
  DELIVERY: 'deliveryId',
  PROGRESS: 'progressClaimId',
  RETENTION: 'retainedInvoiceId',
} as const satisfies Record<BillingKind, string>;

const SOURCE_TABLES = {
  DELIVERY: sql`sales.delivery`,
  PROGRESS: sql`engineering.progress_claim`,
  RETENTION: sql`finance.customer_invoice`,
} as const satisfies Record<BillingKind, unknown>;

const lockSources = (tx: Tx, kind: BillingKind, ids: string[]) =>
  tx.$queryRaw(
    sql`select id from ${SOURCE_TABLES[kind]} where id = any(${ids}::uuid[]) order by id for update`,
  );

const billableDocuments = (tx: Tx, where: ReturnType<typeof sql>) =>
  tx.$queryRaw<Billable[]>(sql`
    select kind, id, doc_no as "docNo", doc_date::text as "docDate",
           billable_from::text as "billableFrom", business_unit_id as "businessUnitId",
           customer_id as "customerId", project_id as "projectId", contract_id as "contractId",
           contract_no as "contractNo", reference, payment_term_id as "paymentTermId",
           sales_type as "salesType", amount, retention_amount as "retentionAmount"
      from finance.billable_document where ${where}
     order by doc_date, doc_no limit 500`);

/** Sisa piutang, atau undefined bila fakturnya dibatalkan. */
async function outstandingOf(tx: Tx, id: string): Promise<Amount | undefined> {
  const [row] = await tx.$queryRaw<{ outstanding: Amount }[]>`
    select outstanding from finance.customer_invoice_balance where customer_invoice_id = ${id}::uuid`;
  return row?.outstanding;
}

async function dueDateOf(tx: Tx, invoiceDate: string, paymentTermId: string): Promise<Date> {
  const { days } = await tx.paymentTerm.findUniqueOrThrow({ where: { id: paymentTermId } });
  const dueDate = new Date(invoiceDate);
  dueDate.setUTCDate(dueDate.getUTCDate() + days);
  return dueDate;
}

function toLines(line: Full['lines'][number]): CustomerInvoiceLineDto[] {
  const { delivery, progressClaim, retainedInvoice } = line;
  if (delivery) {
    return delivery.lines.map(({ qtyAccepted, amount, orderLine }) => ({
      source: { id: delivery.id, docNo: delivery.deliveryNo },
      description: orderLine.description,
      qty: qtyAccepted!.toFixed(),
      uom: orderLine.uom.code,
      unitPrice: orderLine.unitPrice.toFixed(),
      amount: amount!.toFixed(2),
      retentionAmount: '0.00',
    }));
  }
  return [
    {
      source: progressClaim
        ? { id: line.progressClaimId!, docNo: progressClaim.claimNo }
        : { id: line.retainedInvoiceId!, docNo: retainedInvoice!.invoiceNo },
      description: progressClaim?.description ?? `Retensi ${retainedInvoice!.invoiceNo}`,
      qty: null,
      uom: null,
      unitPrice: null,
      amount: line.amount.toFixed(2),
      retentionAmount: line.retentionAmount.toFixed(2),
    },
  ];
}

const commandsFor = (
  ctx: ActorContext,
  { status, businessUnitId }: Full,
): CustomerInvoiceCommand[] =>
  status === 'POSTED' &&
  ctx.buIds.includes(businessUnitId) &&
  permissionsOf(ctx.roles).includes('receivable.manage')
    ? ['update', 'credit', 'cancel']
    : [];

const toRow = (row: Row): CustomerInvoiceRowDto => ({
  id: row.id,
  invoiceNo: row.invoiceNo,
  kind: row.kind as BillingKind,
  status: row.status as CustomerInvoiceStatus,
  customer: row.customer,
  businessUnit: row.businessUnit,
  taxInvoiceNo: row.taxInvoiceNo,
  invoiceDate: isoDate(row.invoiceDate),
  dueDate: isoDate(row.dueDate),
  totalAmount: row.totalAmount.toFixed(2),
});

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
