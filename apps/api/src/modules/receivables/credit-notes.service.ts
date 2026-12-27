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
  documentNotFound,
  DocumentsService,
  today,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { needsDirector, rupiah, totalOf } from '../../platform/money/amounts.js';
import { JournalService } from '../finance/journal.service.js';
import { PostingRules } from '../finance/posting-rules.service.js';
import { SignedLines } from '../finance/signed-lines.js';
import { reference } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { isInspected } from '../sales/customer-returns.service.js';
import type {
  CreateCreditNoteDto,
  CreditNoteCommand,
  CreditNoteDetailDto,
  CreditNotePageDto,
  CreditNoteRowDto,
  ListCreditNotesQuery,
} from './credit-notes.dto.js';
import type { CancelCustomerInvoiceDto, CreditNoteStatus } from './customer-invoices.dto.js';

type Amount = InstanceType<typeof Decimal>;

const SOURCE = 'CREDIT_NOTE';

const full = {
  id: true,
  noteNo: true,
  status: true,
  customerInvoiceId: true,
  customerInvoice: {
    select: {
      id: true,
      invoiceNo: true,
      kind: true,
      customer: reference,
      businessUnitId: true,
      businessUnit: reference,
      receivableAccountId: true,
      vatRate: { select: { accountId: true } },
    },
  },
  customerReturn: { select: { id: true, returnNo: true } },
  creditDate: true,
  reason: true,
  taxNoteNo: true,
  netAmount: true,
  vatAmount: true,
  totalAmount: true,
  journalId: true,
  journal: { select: { id: true, journalNo: true } },
  createdAt: true,
  creator: { select: { displayName: true } },
  version: true,
} as const satisfies Prisma.CreditNoteSelect;

type Row = Prisma.CreditNoteGetPayload<{ select: typeof full }>;

/**
 * Nota kredit mengurangi piutang satu faktur. Disetujui Finance lain, ditambah Direktur di atas
 * batas nilainya, seperti pembayaran (K-21).
 */
@Injectable()
export class CreditNotes implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(PostingRules) private readonly rules: PostingRules,
  ) {}

  onModuleInit(): void {
    const setStatus = async (tx: Tx, id: string, status: CreditNoteStatus) => {
      await tx.creditNote.update({
        where: { id, status: 'SUBMITTED' },
        data: { status, version: { increment: 1 } },
      });
    };
    this.approvals.register('CN', {
      onApproved: (tx, ctx, { docId }) => this.post(tx, ctx, docId),
      onRejected: (tx, _, { docId }) => setStatus(tx, docId, 'REJECTED'),
      onWithdrawn: (tx, _, { docId }) => setStatus(tx, docId, 'CANCELLED'),
    });
  }

  async list(tx: Tx, ctx: ActorContext, query: ListCreditNotesQuery): Promise<CreditNotePageDto> {
    const { search, status, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.CreditNoteWhereInput = {
      customerInvoice: { businessUnitId: readableBusinessUnits(ctx) },
      ...(status && { status }),
      ...(search && {
        OR: [
          { noteNo: contains },
          { taxNoteNo: contains },
          { customerInvoice: { invoiceNo: contains } },
          { customerInvoice: { customer: { name: contains } } },
          { customerReturn: { returnNo: contains } },
        ],
      }),
    };
    const rows = await tx.creditNote.findMany({
      where,
      select: full,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.creditNote.count({ where }) };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<CreditNoteDetailDto> {
    const row = await tx.creditNote.findFirst({
      where: { id, customerInvoice: { businessUnitId: readableBusinessUnits(ctx) } },
      select: full,
    });
    if (!row) throw documentNotFound();
    const decidableStepId = await this.approvals.decidableStepOf(tx, ctx, id);
    return {
      ...toRow(row),
      reason: row.reason,
      taxNoteNo: row.taxNoteNo,
      netAmount: row.netAmount.toFixed(2),
      vatAmount: row.vatAmount.toFixed(2),
      journal: row.journal && { id: row.journal.id, docNo: row.journal.journalNo },
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      version: row.version,
      // Yang diminta memutuskan bukan pengajunya, jadi tidak bisa menarik.
      commands: decidableStepId ? [] : commandsFor(ctx, row),
      decidableStepId,
      approvals: await this.approvals.history(tx, 'CN', id),
    };
  }

  /** Langsung diajukan. Yang ditolak dibuat baru. */
  async create(
    tx: Tx,
    ctx: ActorContext,
    { returnId, invoiceId, amount, creditDate, reason, taxNoteNo }: CreateCreditNoteDto,
  ): Promise<CreatedDocumentDto> {
    if (Boolean(returnId) === Boolean(invoiceId) || Boolean(invoiceId) !== Boolean(amount)) {
      throw invalid('SOURCE_REQUIRED', 'Pilih returnya, atau faktur dan nilai potongannya');
    }
    const basis = returnId
      ? await returnBasis(tx, returnId)
      : { invoiceId: invoiceId!, net: new Decimal(amount!) };
    await this.documents.lock(tx, 'customer_invoice', basis.invoiceId);
    const invoice = await tx.customerInvoice.findUniqueOrThrow({
      where: { id: basis.invoiceId },
      include: {
        customer: { select: { name: true } },
        creditNotes: { where: { status: { in: ['SUBMITTED', 'POSTED'] } } },
      },
    });
    assertCanActIn(ctx, invoice.businessUnitId);
    if (invoice.status !== 'POSTED') throw wrongStatus('Fakturnya sudah dibatalkan');
    if (creditDate > (await today(tx)) || new Date(creditDate) < invoice.invoiceDate) {
      throw invalid(
        'DATES_INVALID',
        'Tanggal nota kredit tidak boleh sebelum tanggal faktur atau sesudah hari ini',
      );
    }
    const { creditNotes } = invoice;
    const left = invoice.netAmount.minus(totalOf(creditNotes.map((note) => note.netAmount)));
    if (basis.net.greaterThan(left)) {
      throw new ConflictException({
        code: 'CREDIT_EXCEEDS',
        message: `Nilai ${invoice.invoiceNo} yang belum dikreditkan ${rupiah(left)}`,
      });
    }
    // Nota kredit terakhir membawa sisa pembulatan PPN-nya.
    const vatAmount = basis.net.equals(left)
      ? invoice.vatAmount.minus(totalOf(creditNotes.map((note) => note.vatAmount)))
      : invoice.vatAmount
          .times(basis.net)
          .dividedBy(invoice.netAmount)
          .toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
    const totalAmount = basis.net.plus(vatAmount);
    await assertOutstanding(tx, invoice, totalAmount);

    const { businessUnitId } = invoice;
    const noteNo = await this.documents.nextNumber(tx, ctx, 'CN', businessUnitId);
    const { id } = await tx.creditNote.create({
      data: {
        organizationId: ctx.organizationId,
        noteNo,
        customerInvoiceId: invoice.id,
        customerReturnId: returnId,
        creditDate: new Date(creditDate),
        reason,
        taxNoteNo,
        netAmount: basis.net,
        vatAmount,
        totalAmount,
        createdBy: ctx.userId,
      },
      select: { id: true },
    });
    await this.approvals.submit(tx, ctx, {
      docType: 'CN',
      docId: id,
      docNo: noteNo,
      title: `Nota kredit faktur ${invoice.invoiceNo}, ${invoice.customer.name}`.slice(0, 200),
      amount: totalAmount.toFixed(),
      businessUnitId,
      steps: [
        { role: 'FINANCE' },
        ...(needsDirector(totalAmount) ? [{ role: 'DIRECTOR' } as const] : []),
      ],
    });
    await this.documents.record(tx, ctx, 'credit_note', 'created', id, { noteNo });
    return { id, docNo: noteNo };
  }

  withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'CN', id);
  }

  /** Piutangnya kembali, dan returnya bisa dikreditkan lagi. */
  async cancel(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, reason }: CancelCustomerInvoiceDto,
  ): Promise<void> {
    await this.documents.lock(tx, 'credit_note', id, version);
    const row = await tx.creditNote.findUniqueOrThrow({ where: { id }, select: full });
    assertCanActIn(ctx, row.customerInvoice.businessUnitId);
    if (row.status !== 'POSTED') throw wrongStatus('Nota kredit ini belum atau tidak berlaku');
    await this.journals.reverse(tx, ctx, row.journalId!, {
      journalDate: await today(tx),
      description: `Batal nota kredit ${row.noteNo}`,
    });
    await tx.creditNote.update({
      where: { id },
      data: { status: 'CANCELLED', version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'credit_note', 'cancelled', id, { reason });
  }

  /**
   * Pendapatan proyek diakui menurut kemajuannya (K-17), jadi potongannya mengurangi tagihan
   * kontrak, bukan pendapatan.
   */
  private async post(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    const row = await tx.creditNote.findUniqueOrThrow({ where: { id }, select: full });
    const { customerInvoice: invoice } = row;
    await this.documents.lock(tx, 'customer_invoice', invoice.id);
    await assertOutstanding(tx, invoice, row.totalAmount);
    const { businessUnitId } = invoice;
    const lines = new SignedLines();
    const accountId = await this.rules.accountFor(tx, {
      purpose: invoice.kind === 'DELIVERY' ? 'SALES_RETURN' : 'CONTRACT_BALANCE',
      businessUnitId,
    });
    lines.add(accountId, { businessUnitId }, row.netAmount);
    if (invoice.vatRate) lines.add(invoice.vatRate.accountId, { businessUnitId }, row.vatAmount);
    lines.add(invoice.receivableAccountId, { businessUnitId }, row.totalAmount.negated());
    const journal = await this.journals.post(tx, ctx, {
      journalDate: isoDate(row.creditDate),
      businessUnitId,
      description: `Nota kredit ${row.noteNo}, faktur ${invoice.invoiceNo}`,
      source: { type: SOURCE, id },
      lines: lines.toInput(),
    });
    await tx.creditNote.update({
      where: { id, status: 'SUBMITTED' },
      data: { status: 'POSTED', journalId: journal.id, version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'credit_note', 'posted', id);
  }
}

/** Faktur dan nilai barang yang diretur, setelah diputuskan QC. */
async function returnBasis(tx: Tx, id: string): Promise<{ invoiceId: string; net: Amount }> {
  const row = await tx.customerReturn.findUnique({
    where: { id },
    include: {
      lines: { include: { lot: { select: { qualityStatus: true } } } },
      creditNotes: { where: { status: { in: ['SUBMITTED', 'POSTED'] } } },
      delivery: {
        select: { customerInvoiceLines: { where: { active: true } } },
      },
    },
  });
  if (!row) throw documentNotFound();
  if (row.creditNotes[0]) {
    throw wrongStatus(`Retur ini sudah punya nota kredit ${row.creditNotes[0].noteNo}`);
  }
  if (!isInspected(row.lines)) {
    throw wrongStatus('Barang returnya belum diputuskan QC');
  }
  const [line] = row.delivery.customerInvoiceLines;
  if (!line) throw wrongStatus('Surat jalannya belum difaktur. Buat fakturnya dulu.');
  return { invoiceId: line.customerInvoiceId, net: totalOf(row.lines.map(({ amount }) => amount)) };
}

/** Fakturnya sudah terkunci. */
async function assertOutstanding(
  tx: Tx,
  { id, invoiceNo }: { id: string; invoiceNo: string },
  amount: Amount,
): Promise<void> {
  const [balance] = await tx.$queryRaw<{ outstanding: Amount }[]>`
    select outstanding from finance.customer_invoice_balance where customer_invoice_id = ${id}::uuid`;
  if (balance && !amount.greaterThan(balance.outstanding)) return;
  throw new ConflictException({
    code: 'ALREADY_PAID',
    message:
      `Sisa piutang ${invoiceNo} ${rupiah(balance?.outstanding ?? new Decimal(0))}, kurang dari nota kreditnya. ` +
      'Batalkan dulu alokasi pembayarannya, supaya uangnya menjadi uang muka customer.',
  });
}

function commandsFor(ctx: ActorContext, { status, customerInvoice }: Row): CreditNoteCommand[] {
  const manages =
    permissionsOf(ctx.roles).includes('receivable.manage') &&
    ctx.buIds.includes(customerInvoice.businessUnitId);
  if (!manages) return [];
  if (status === 'SUBMITTED') return ['withdraw'];
  return status === 'POSTED' ? ['cancel'] : [];
}

const toRow = (row: Row): CreditNoteRowDto => ({
  id: row.id,
  noteNo: row.noteNo,
  status: row.status as CreditNoteStatus,
  customer: row.customerInvoice.customer,
  businessUnit: row.customerInvoice.businessUnit,
  invoice: { id: row.customerInvoice.id, docNo: row.customerInvoice.invoiceNo },
  customerReturn: row.customerReturn && {
    id: row.customerReturn.id,
    docNo: row.customerReturn.returnNo,
  },
  creditDate: isoDate(row.creditDate),
  totalAmount: row.totalAmount.toFixed(2),
});

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
