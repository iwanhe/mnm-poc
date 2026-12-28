import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import {
  documentNotFound,
  DocumentsService,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { reference } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { MasterRecords } from '../master-data/master-records.service.js';
import type {
  InquiryCommand,
  InquiryDetailDto,
  InquiryPageDto,
  InquiryRowDto,
  InquiryStatus,
  ListInquiriesQuery,
  SaveInquiryDto,
} from './inquiries.dto.js';
import { salesTypeOf, type SalesType } from './sales-types.js';

const summary = {
  id: true,
  inquiryNo: true,
  status: true,
  salesType: true,
  businessUnitId: true,
  businessUnit: reference,
  customer: reference,
  needDate: true,
  createdAt: true,
  version: true,
  creator: { select: { displayName: true } },
  lines: { select: { description: true }, orderBy: { lineNo: 'asc' } },
} as const satisfies Prisma.InquirySelect;

const full = {
  ...summary,
  notes: true,
  closeReason: true,
  customer: { select: { ...reference.select, paymentTermId: true } },
  lines: {
    select: {
      id: true,
      itemId: true,
      item: reference,
      description: true,
      qty: true,
      uom: reference,
      estimates: {
        select: { id: true, estimateNo: true, createdAt: true, totalCost: true },
        orderBy: { id: 'desc' },
      },
    },
    orderBy: { lineNo: 'asc' },
  },
  quotations: {
    select: { id: true, quotationNo: true, status: true },
    orderBy: { id: 'desc' },
  },
} as const satisfies Prisma.InquirySelect;

type Row = Prisma.InquiryGetPayload<{ select: typeof summary }>;
type Full = Prisma.InquiryGetPayload<{ select: typeof full }>;

/** Permintaan customer, dasar estimasi dan quotation (REQ-17.6). */
@Injectable()
export class InquiriesService {
  constructor(
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  async list(tx: Tx, ctx: ActorContext, query: ListInquiriesQuery): Promise<InquiryPageDto> {
    const { search, status, customerId, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.InquiryWhereInput = {
      businessUnitId: readableBusinessUnits(ctx),
      ...(status && { status }),
      ...(customerId && { customerId }),
      ...(search && {
        OR: [
          { inquiryNo: contains },
          { customer: { name: contains } },
          { lines: { some: { description: contains } } },
        ],
      }),
    };
    const rows = await tx.inquiry.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.inquiry.count({ where }) };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<InquiryDetailDto> {
    const row = await tx.inquiry.findFirst({
      where: { id, businessUnitId: readableBusinessUnits(ctx) },
      select: full,
    });
    if (!row) throw documentNotFound();
    const permissions = permissionsOf(ctx.roles);
    const withRecipe = await tx.recipe.findMany({
      where: {
        businessUnitId: row.businessUnitId,
        itemId: { in: row.lines.flatMap((line) => line.itemId ?? []) },
        versions: { some: { status: 'APPROVED' } },
      },
      select: { itemId: true },
    });
    const projects = await tx.project.findMany({
      where: {
        customerId: row.customer.id,
        businessUnitId: row.businessUnitId,
        status: 'ACTIVE',
      },
      select: { id: true, projectNo: true, name: true },
      orderBy: { id: 'desc' },
    });
    const estimable = new Set(withRecipe.map(({ itemId }) => itemId));
    const costs = permissions.includes('estimate.read');
    return {
      ...toRow(row),
      notes: row.notes,
      closeReason: row.closeReason,
      paymentTermId: row.customer.paymentTermId,
      lines: row.lines.map(({ estimates, itemId, qty, ...line }) => ({
        ...line,
        qty: qty.toFixed(),
        estimable: itemId !== null && estimable.has(itemId),
        estimates: costs
          ? estimates.map(({ estimateNo, totalCost, ...estimate }) => ({
              ...estimate,
              docNo: estimateNo,
              totalCost: totalCost.toFixed(),
            }))
          : [],
      })),
      projects: projects.map(({ projectNo, ...project }) => ({ ...project, docNo: projectNo })),
      quotations: permissions.includes('quotation.read')
        ? row.quotations.map(({ quotationNo, ...quotation }) => ({
            ...quotation,
            docNo: quotationNo,
          }))
        : [],
      commands: commandsFor(ctx, row, estimable.size > 0),
    };
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    { lines, ...input }: SaveInquiryDto,
  ): Promise<CreatedDocumentDto> {
    const data = await this.resolve(tx, ctx, input);
    const resolved = await this.resolveLines(tx, lines);
    const inquiryNo = await this.documents.nextNumber(tx, ctx, 'INQ', data.businessUnitId);
    const { organizationId } = ctx;
    const { id } = await tx.inquiry.create({
      data: { ...data, organizationId, inquiryNo, createdBy: ctx.userId },
      select: { id: true },
    });
    await tx.inquiryLine.createMany({
      data: resolved.map((line) => ({ ...line, organizationId, inquiryId: id })),
    });
    await this.documents.record(tx, ctx, 'inquiry', 'created', id, { inquiryNo });
    return { id, docNo: inquiryNo };
  }

  /** Setelah ada estimasi atau quotation, isinya menjadi dasar harga dan tidak bisa berubah. */
  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    { lines, ...input }: SaveInquiryDto,
  ): Promise<void> {
    const row = await this.lockOpen(tx, ctx, id, version);
    if (isPriced(row)) {
      throw wrongStatus('Inquiry ini sudah dipakai estimasi atau quotation. Buat inquiry baru.');
    }
    const data = await this.resolve(tx, ctx, input);
    // Nomornya memuat kode BU.
    if (data.businessUnitId !== row.businessUnitId) {
      throw invalid('SALES_TYPE_UNIT_FIXED', 'Tipe penjualan hanya bisa diganti di BU yang sama');
    }
    const resolved = await this.resolveLines(tx, lines);
    await tx.inquiry.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
    await tx.inquiryLine.deleteMany({ where: { inquiryId: id } });
    await tx.inquiryLine.createMany({
      data: resolved.map((line) => ({
        ...line,
        organizationId: ctx.organizationId,
        inquiryId: id,
      })),
    });
    await this.documents.record(tx, ctx, 'inquiry', 'updated', id);
  }

  async close(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    closeReason: string,
  ): Promise<void> {
    const row = await this.lockOpen(tx, ctx, id, version);
    if (row.quotations.some(({ status }) => LIVE_QUOTATIONS.includes(status))) {
      throw wrongStatus('Selesaikan atau batalkan dulu quotation dari inquiry ini');
    }
    await tx.inquiry.update({
      where: { id },
      data: { status: 'CLOSED', closeReason, version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'inquiry', 'closed', id, { reason: closeReason });
  }

  /** Untuk modul yang memakai isi inquiry; isinya tidak bisa berubah sampai transaksi selesai. */
  async lockOpen(tx: Tx, ctx: ActorContext, id: string, version?: number): Promise<Full> {
    await this.documents.lock(tx, 'inquiry', id, version);
    const row = await tx.inquiry.findUniqueOrThrow({ where: { id }, select: full });
    assertCanActIn(ctx, row.businessUnitId);
    if (row.status !== 'OPEN') throw wrongStatus('Inquiry ini sudah ditutup');
    return row;
  }

  private async resolve(tx: Tx, ctx: ActorContext, input: Omit<SaveInquiryDto, 'lines'>) {
    const { salesType, customerId, needDate, notes } = input;
    const { id: businessUnitId } = await unitOf(tx, salesType);
    assertCanActIn(ctx, businessUnitId);
    await this.records.requireActive(tx, 'customer', customerId);
    return {
      salesType,
      businessUnitId,
      customerId,
      needDate: needDate ? new Date(needDate) : null,
      notes: notes ?? null,
    };
  }

  private async resolveLines(tx: Tx, lines: SaveInquiryDto['lines']) {
    const items = await tx.item.findMany({
      where: { id: { in: lines.flatMap((line) => line.itemId ?? []) }, active: true },
      select: { id: true, uomId: true },
    });
    const uomOf = new Map(items.map((item) => [item.id, item.uomId]));
    const uoms = await tx.uom.count({
      where: {
        id: { in: lines.flatMap((line) => (line.itemId ? [] : (line.uomId ?? []))) },
        active: true,
      },
    });
    const free = new Set(lines.flatMap((line) => (line.itemId ? [] : (line.uomId ?? []))));
    if (uoms !== free.size) throw invalid('UOM_UNKNOWN', 'Ada satuan yang tidak dikenal');
    return lines.map((line, index) => {
      const uomId = line.itemId ? uomOf.get(line.itemId) : line.uomId;
      if (line.itemId && !uomId) throw invalid('ITEM_UNKNOWN', 'Ada item yang tidak aktif');
      if (!uomId) throw invalid('UOM_REQUIRED', 'Pilih satuan untuk baris tanpa kode item');
      return {
        lineNo: index + 1,
        itemId: line.itemId ?? null,
        description: line.description,
        qty: line.qty,
        uomId,
      };
    });
  }
}

/** Quotation yang masih bisa menjadi Sales Order. */
const LIVE_QUOTATIONS: readonly string[] = ['DRAFT', 'SUBMITTED', 'REJECTED', 'SENT', 'ACCEPTED'];

const isPriced = (row: Full) =>
  row.quotations.length > 0 || row.lines.some((line) => line.estimates.length > 0);

export const unitOf = (tx: Tx, salesType: SalesType) =>
  tx.businessUnit.findFirstOrThrow({ where: { code: salesTypeOf(salesType).unit } });

function commandsFor(ctx: ActorContext, row: Full, estimable: boolean): InquiryCommand[] {
  if (row.status !== 'OPEN' || !ctx.buIds.includes(row.businessUnitId)) return [];
  const permissions = permissionsOf(ctx.roles);
  const sells = permissions.includes('inquiry.create');
  const live = row.quotations.some(({ status }) => LIVE_QUOTATIONS.includes(status));
  return [
    ...(sells && !isPriced(row) ? (['update'] as const) : []),
    ...(sells && !live ? (['close'] as const) : []),
    ...(estimable && permissions.includes('estimate.create') ? (['estimate'] as const) : []),
    ...(permissions.includes('quotation.create') ? (['quote'] as const) : []),
  ];
}

function toRow(row: Row): InquiryRowDto {
  const { id, code, name } = row.customer;
  return {
    id: row.id,
    inquiryNo: row.inquiryNo,
    status: row.status as InquiryStatus,
    salesType: row.salesType as SalesType,
    businessUnit: row.businessUnit,
    customer: { id, code, name },
    needDate: row.needDate?.toISOString().slice(0, 10) ?? null,
    summary: row.lines.map((line) => line.description).join(', '),
    createdBy: row.creator.displayName,
    createdAt: row.createdAt,
    version: row.version,
  };
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
