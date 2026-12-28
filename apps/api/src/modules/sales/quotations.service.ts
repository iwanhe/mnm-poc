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
import { lineAmount, totalOf } from '../../platform/money/amounts.js';
import { addToContract, lockRunning } from '../engineering/contract-additions.js';
import { reference } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { MasterRecords } from '../master-data/master-records.service.js';
import { InquiriesService } from './inquiries.service.js';
import { orderedQty } from './price-agreements.service.js';
import { projectOf } from './sales-orders.service.js';
import type {
  CreateSalesQuotationDto,
  ListSalesQuotationsQuery,
  QuotationCommand,
  QuotationStatus,
  SalesQuotationContentDto,
  SalesQuotationDetailDto,
  SalesQuotationPageDto,
  SalesQuotationRowDto,
} from './quotations.dto.js';
import type { SalesType } from './sales-types.js';

type Amount = InstanceType<typeof Decimal>;

const summary = {
  id: true,
  quotationNo: true,
  status: true,
  validUntil: true,
  version: true,
  inquiry: {
    select: {
      id: true,
      inquiryNo: true,
      salesType: true,
      businessUnitId: true,
      businessUnit: reference,
      customer: reference,
    },
  },
  lines: {
    select: { unitPrice: true, inquiryLine: { select: { qty: true } } },
  },
} as const satisfies Prisma.QuotationSelect;

const full = {
  ...summary,
  paymentTerm: reference,
  additionalProject: { select: { id: true, projectNo: true } },
  notes: true,
  response: true,
  respondedAt: true,
  createdAt: true,
  creator: { select: { displayName: true } },
  lines: {
    select: {
      id: true,
      inquiryLineId: true,
      unitPrice: true,
      manualCost: true,
      costNote: true,
      estimate: { select: { id: true, estimateNo: true, totalCost: true } },
      inquiryLine: {
        select: { qty: true, description: true, item: reference, uom: { select: { code: true } } },
      },
    },
    orderBy: { lineNo: 'asc' },
  },
} as const satisfies Prisma.QuotationSelect;

type Row = Prisma.QuotationGetPayload<{ select: typeof summary }>;
type Full = Prisma.QuotationGetPayload<{ select: typeof full }>;

/** Penawaran harga. Selalu disetujui Direktur sebelum dikirim ke customer (K-01). */
@Injectable()
export class QuotationsService implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(InquiriesService) private readonly inquiries: InquiriesService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  onModuleInit(): void {
    const setStatus = async (tx: Tx, id: string, status: QuotationStatus) => {
      await tx.quotation.update({
        where: { id, status: 'SUBMITTED' },
        data: { status, version: { increment: 1 } },
      });
    };
    this.approvals.register('QT', {
      onApproved: (tx, _, { docId }) => setStatus(tx, docId, 'SENT'),
      onRejected: (tx, _, { docId }) => setStatus(tx, docId, 'REJECTED'),
      onWithdrawn: (tx, _, { docId }) => setStatus(tx, docId, 'DRAFT'),
    });
  }

  async list(
    tx: Tx,
    ctx: ActorContext,
    query: ListSalesQuotationsQuery,
  ): Promise<SalesQuotationPageDto> {
    const { search, status, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.QuotationWhereInput = {
      inquiry: { businessUnitId: readableBusinessUnits(ctx) },
      ...(status && { status }),
      ...(search && {
        OR: [
          { quotationNo: contains },
          { inquiry: { customer: { name: contains } } },
          { lines: { some: { inquiryLine: { description: contains } } } },
        ],
      }),
    };
    const rows = await tx.quotation.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.quotation.count({ where }) };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<SalesQuotationDetailDto> {
    const row = await tx.quotation.findFirst({
      where: { id, inquiry: { businessUnitId: readableBusinessUnits(ctx) } },
      select: full,
    });
    if (!row) throw documentNotFound();
    const amount = amountOf(row);
    const cost = totalOf(row.lines.map(costOf));
    const ordered = await orderedQty(tx, 'quotation', id);
    const project = row.additionalProject ? null : await projectOf(tx, id);
    const open =
      !project &&
      !row.additionalProject &&
      row.lines.some((line) => line.inquiryLine.qty.greaterThan(ordered.get(line.id) ?? 0));
    return {
      ...toRow(row),
      inquiry: { id: row.inquiry.id, docNo: row.inquiry.inquiryNo },
      paymentTerm: row.paymentTerm,
      project: project && { id: project.id, docNo: project.projectNo },
      additionalProject: row.additionalProject && {
        id: row.additionalProject.id,
        docNo: row.additionalProject.projectNo,
      },
      notes: row.notes,
      response: row.response,
      respondedAt: row.respondedAt,
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      cost: cost.toFixed(),
      margin: amount.minus(cost).toFixed(),
      marginPct: marginPct(amount, cost),
      lines: row.lines.map((line) => {
        const { qty, uom, item, description } = line.inquiryLine;
        const lineTotal = lineAmount(qty, line.unitPrice);
        return {
          id: line.id,
          inquiryLineId: line.inquiryLineId,
          item,
          description,
          qty: qty.toFixed(),
          uom: uom.code,
          unitPrice: line.unitPrice.toFixed(),
          amount: lineTotal.toFixed(),
          orderedQty: (ordered.get(line.id) ?? new Decimal(0)).toFixed(),
          estimate: line.estimate && { id: line.estimate.id, docNo: line.estimate.estimateNo },
          costNote: line.costNote,
          cost: costOf(line).toFixed(),
          marginPct: marginPct(lineTotal, costOf(line)),
        };
      }),
      commands: commandsFor(ctx, row, open),
      decidableStepId: await this.approvals.decidableStepOf(tx, ctx, id),
      approvals: await this.approvals.history(tx, 'QT', id),
    };
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    { inquiryId, ...content }: CreateSalesQuotationDto,
  ): Promise<CreatedDocumentDto> {
    const data = await this.resolve(tx, ctx, inquiryId, content);
    const quotationNo = await this.documents.nextSalesNumber(tx, ctx, 'QUOTATION');
    const { id } = await tx.quotation.create({
      data: {
        ...data,
        quotationNo,
        inquiryId,
        organizationId: ctx.organizationId,
        createdBy: ctx.userId,
      },
      select: { id: true },
    });
    await this.writeLines(tx, ctx, id, content);
    await this.documents.record(tx, ctx, 'quotation', 'created', id, { quotationNo });
    return { id, docNo: quotationNo };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    content: SalesQuotationContentDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertEditable(row.status);
    const data = await this.resolve(tx, ctx, row.inquiry.id, content);
    await tx.quotationLine.deleteMany({ where: { quotationId: id } });
    await this.writeLines(tx, ctx, id, content);
    await tx.quotation.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
    await this.documents.record(tx, ctx, 'quotation', 'updated', id);
  }

  async submit(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertEditable(row.status);
    await this.assertNotExpired(tx, row.validUntil);
    const { additionalProject: project } = row;
    if (project) await lockRunning(tx, this.documents, project.id);
    await this.approvals.submit(tx, ctx, {
      docType: 'QT',
      docId: id,
      docNo: row.quotationNo,
      title: (project
        ? `Quotation tambahan ${project.projectNo}, ${row.inquiry.customer.name}`
        : `Quotation ${row.inquiry.customer.name}`
      ).slice(0, 200),
      amount: amountOf(row).toFixed(),
      businessUnitId: row.inquiry.businessUnitId,
      steps: [{ role: 'DIRECTOR' }],
    });
    await this.setStatus(tx, id, 'SUBMITTED');
  }

  withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'QT', id);
  }

  /** Jawaban customer atas penawaran yang sudah dikirim. */
  async respond(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    status: 'ACCEPTED' | 'DECLINED',
    response: string,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (row.status !== 'SENT') {
      throw wrongStatus('Jawaban customer hanya bisa dicatat setelah quotation disetujui');
    }
    if (status === 'ACCEPTED') {
      await this.assertNotExpired(tx, row.validUntil);
      if (row.additionalProject) {
        await addToContract(tx, ctx, this.documents, row.additionalProject.id, {
          quotationNo: row.quotationNo,
          amount: amountOf(row),
        });
      }
    }
    await tx.quotation.update({
      where: { id },
      data: { status, response, respondedAt: new Date(), version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'quotation', status.toLowerCase(), id, { response });
  }

  async cancel(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (!CANCELLABLE.includes(row.status)) {
      throw wrongStatus('Quotation ini sedang diajukan atau sudah dijawab customer');
    }
    await this.setStatus(tx, id, 'CANCELLED');
    await this.documents.record(tx, ctx, 'quotation', 'cancelled', id);
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<Full> {
    await this.documents.lock(tx, 'quotation', id, version);
    const row = await tx.quotation.findUniqueOrThrow({ where: { id }, select: full });
    assertCanActIn(ctx, row.inquiry.businessUnitId);
    return row;
  }

  private async setStatus(tx: Tx, id: string, status: QuotationStatus): Promise<void> {
    await tx.quotation.update({
      where: { id },
      data: { status, version: { increment: 1 } },
    });
  }

  private async assertNotExpired(tx: Tx, validUntil: Date): Promise<void> {
    if (validUntil < new Date(await today(tx))) {
      throw new ConflictException({
        code: 'QUOTATION_EXPIRED',
        message: 'Masa berlaku quotation ini sudah lewat',
      });
    }
  }

  private async resolve(
    tx: Tx,
    ctx: ActorContext,
    inquiryId: string,
    { lines, paymentTermId, validUntil, additionalProjectId, notes }: SalesQuotationContentDto,
  ) {
    const inquiry = await this.inquiries.lockOpen(tx, ctx, inquiryId);
    if (additionalProjectId) {
      const project = await lockRunning(tx, this.documents, additionalProjectId);
      if (
        project.customerId !== inquiry.customer.id ||
        project.businessUnitId !== inquiry.businessUnitId
      ) {
        throw invalid('PROJECT_MISMATCH', 'Proyeknya bukan milik customer dan BU inquiry ini');
      }
      // Tagihannya memakai termin proyek, jadi yang ditawarkan tidak boleh berbeda.
      if (project.paymentTermId !== paymentTermId) {
        throw invalid('TERM_MISMATCH', 'Termin pembayarannya harus sama dengan proyeknya');
      }
    }
    await this.records.requireActive(tx, 'payment_term', paymentTermId);
    await this.assertNotExpired(tx, new Date(validUntil));
    if (new Set(lines.map((line) => line.inquiryLineId)).size !== lines.length) {
      throw invalid('LINE_DUPLICATE', 'Satu baris inquiry cukup ditawarkan sekali');
    }
    const estimable = await tx.recipe.findMany({
      where: {
        businessUnitId: inquiry.businessUnitId,
        itemId: { in: inquiry.lines.flatMap((line) => line.itemId ?? []) },
        versions: { some: { status: 'APPROVED' } },
      },
      select: { itemId: true },
    });
    for (const line of lines) {
      const source = inquiry.lines.find(({ id }) => id === line.inquiryLineId);
      if (!source) throw invalid('LINE_UNKNOWN', 'Ada baris yang bukan bagian dari inquiry ini');
      if (line.estimateId) {
        if (!source.estimates.some(({ id }) => id === line.estimateId)) {
          throw invalid('ESTIMATE_UNKNOWN', 'Estimasinya bukan untuk baris inquiry ini');
        }
        if (line.manualCost != null || line.costNote != null) {
          throw invalid('COST_AMBIGUOUS', 'Pilih estimasi atau isi biaya sendiri, tidak keduanya');
        }
      } else if (estimable.some(({ itemId }) => itemId === source.itemId)) {
        throw invalid(
          'ESTIMATE_REQUIRED',
          `Biaya ${source.item!.code} bisa dihitung dari recipe. Buat estimasinya dulu.`,
        );
      } else if (line.manualCost == null || line.costNote == null) {
        throw invalid('COST_REQUIRED', 'Isi perkiraan biaya dan dasar perhitungannya');
      }
      lineAmount(source.qty, line.unitPrice);
    }
    totalOf(
      lines.map((line) =>
        lineAmount(inquiry.lines.find(({ id }) => id === line.inquiryLineId)!.qty, line.unitPrice),
      ),
    );
    return {
      paymentTermId,
      validUntil: new Date(validUntil),
      additionalProjectId: additionalProjectId ?? null,
      notes: notes ?? null,
    };
  }

  private async writeLines(
    tx: Tx,
    { organizationId }: ActorContext,
    quotationId: string,
    { lines }: SalesQuotationContentDto,
  ): Promise<void> {
    await tx.quotationLine.createMany({
      data: lines.map((line, index) => ({
        organizationId,
        quotationId,
        lineNo: index + 1,
        inquiryLineId: line.inquiryLineId,
        unitPrice: line.unitPrice,
        estimateId: line.estimateId ?? null,
        manualCost: line.manualCost ?? null,
        costNote: line.costNote ?? null,
      })),
    });
  }
}

const CANCELLABLE: readonly string[] = [...EDITABLE, 'SENT'];

const amountOf = ({ lines }: Row): Amount =>
  totalOf(lines.map((line) => lineAmount(line.inquiryLine.qty, line.unitPrice)));

/** Salah satunya dijamin check constraint. */
const costOf = (line: Full['lines'][number]): Amount =>
  line.estimate?.totalCost ?? line.manualCost!;

/** Margin terhadap harga jual, dua desimal. */
const marginPct = (amount: Amount, cost: Amount): string =>
  amount.isZero()
    ? '0'
    : amount.minus(cost).times(100).dividedBy(amount).toDecimalPlaces(2).toFixed();

function commandsFor(ctx: ActorContext, row: Full, open: boolean): QuotationCommand[] {
  const sells =
    permissionsOf(ctx.roles).includes('quotation.create') &&
    ctx.buIds.includes(row.inquiry.businessUnitId);
  if (!sells) return [];
  return [
    ...(EDITABLE.includes(row.status) ? (['update', 'submit'] as const) : []),
    ...(row.status === 'SUBMITTED' ? (['withdraw'] as const) : []),
    ...(row.status === 'SENT' ? (['accept', 'decline'] as const) : []),
    ...(CANCELLABLE.includes(row.status) ? (['cancel'] as const) : []),
    ...(row.status === 'ACCEPTED' && open ? (['order'] as const) : []),
  ];
}

function toRow(row: Row): SalesQuotationRowDto {
  return {
    id: row.id,
    quotationNo: row.quotationNo,
    status: row.status as QuotationStatus,
    salesType: row.inquiry.salesType as SalesType,
    customer: row.inquiry.customer,
    businessUnit: row.inquiry.businessUnit,
    validUntil: row.validUntil.toISOString().slice(0, 10),
    amount: amountOf(row).toFixed(),
    version: row.version,
  };
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
