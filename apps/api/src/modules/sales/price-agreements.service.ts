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
import { Decimal, TODAY } from '../../platform/db/sql.js';
import {
  assertEditable,
  documentNotFound,
  DocumentsService,
  EDITABLE,
  today,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { reference, stockItem, toStockItem } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { MasterRecords } from '../master-data/master-records.service.js';
import { unitOf } from './inquiries.service.js';
import type {
  CreatePriceAgreementDto,
  CurrentPriceDto,
  CurrentPricesQuery,
  ListPriceAgreementsQuery,
  PriceAgreementDetailDto,
  PriceAgreementPageDto,
  PriceAgreementRowDto,
  PriceCommand,
  PriceKind,
  PriceStatus,
  SavePriceAgreementDto,
} from './price-agreements.dto.js';
import type { SalesType } from './sales-types.js';

type Amount = InstanceType<typeof Decimal>;

const summary = {
  id: true,
  docNo: true,
  kind: true,
  status: true,
  salesType: true,
  businessUnitId: true,
  customer: reference,
  validFrom: true,
  validUntil: true,
  version: true,
} as const satisfies Prisma.PriceAgreementSelect;

const full = {
  ...summary,
  businessUnit: reference,
  customerPo: true,
  paymentTerm: reference,
  notes: true,
  createdAt: true,
  creator: { select: { displayName: true } },
  lines: {
    select: { id: true, itemId: true, item: stockItem, unitPrice: true, maxQty: true },
    orderBy: { lineNo: 'asc' },
  },
} as const satisfies Prisma.PriceAgreementSelect;

type Row = Prisma.PriceAgreementGetPayload<{ select: typeof summary }>;
type Full = Prisma.PriceAgreementGetPayload<{ select: typeof full }>;

/**
 * Harga yang disetujui Direktur. Price list menggantikan harga lama per item, dan yang khusus
 * untuk satu customer mengalahkan yang umum. Harga lelang aval dicatat di sini (K-08).
 */
@Injectable()
export class PriceAgreementsService implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  onModuleInit(): void {
    const setStatus = async (tx: Tx, id: string, status: PriceStatus) => {
      await tx.priceAgreement.update({
        where: { id, status: 'SUBMITTED' },
        data: { status, version: { increment: 1 } },
      });
    };
    this.approvals.register('PL', {
      onApproved: (tx, _, { docId }) => setStatus(tx, docId, 'APPROVED'),
      onRejected: (tx, _, { docId }) => setStatus(tx, docId, 'REJECTED'),
      onWithdrawn: (tx, _, { docId }) => setStatus(tx, docId, 'DRAFT'),
    });
  }

  async list(
    tx: Tx,
    ctx: ActorContext,
    query: ListPriceAgreementsQuery,
  ): Promise<PriceAgreementPageDto> {
    const { search, status, kind, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.PriceAgreementWhereInput = {
      businessUnitId: readableBusinessUnits(ctx),
      ...(status && { status }),
      ...(kind && { kind }),
      ...(search && {
        OR: [
          { docNo: contains },
          { customer: { name: contains } },
          { customerPo: contains },
          { lines: { some: { item: { OR: [{ code: contains }, { name: contains }] } } } },
        ],
      }),
    };
    const rows = await tx.priceAgreement.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.priceAgreement.count({ where }) };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<PriceAgreementDetailDto> {
    const row = await tx.priceAgreement.findFirst({
      where: { id, businessUnitId: readableBusinessUnits(ctx) },
      select: full,
    });
    if (!row) throw documentNotFound();
    const ordered = await orderedQty(tx, 'agreement', id);
    return {
      ...toRow(row),
      businessUnit: row.businessUnit,
      customerPo: row.customerPo,
      paymentTerm: row.paymentTerm,
      notes: row.notes,
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      lines: row.lines.map((line) => ({
        id: line.id,
        item: toStockItem(line.item),
        unitPrice: line.unitPrice.toFixed(),
        maxQty: line.maxQty?.toFixed() ?? null,
        orderedQty: (ordered.get(line.id) ?? new Decimal(0)).toFixed(),
      })),
      commands: commandsFor(ctx, row, await isValidToday(tx, row)),
      decidableStepId: await this.approvals.decidableStepOf(tx, ctx, id),
      approvals: await this.approvals.history(tx, 'PL', id),
    };
  }

  /** Harga price list hari ini, satu per item. */
  async current(tx: Tx, ctx: ActorContext, query: CurrentPricesQuery): Promise<CurrentPriceDto[]> {
    const { id: businessUnitId } = await unitOf(tx, query.salesType);
    assertCanActIn(ctx, businessUnitId);
    const rows = await tx.$queryRaw<{ id: string }[]>`
      select distinct on (l.item_id) l.id
        from sales.price_agreement a
        join sales.price_agreement_line l on l.agreement_id = a.id
        join mdm.item i on i.id = l.item_id and i.active
       where a.kind = 'PRICE_LIST' and a.status = 'APPROVED' and a.sales_type = ${query.salesType}
         and (a.customer_id is null or a.customer_id = ${query.customerId}::uuid)
         and ${TODAY} between a.valid_from and coalesce(a.valid_until, 'infinity')
       order by l.item_id, a.customer_id is null, a.valid_from desc, a.id desc`;
    const lines = await tx.priceAgreementLine.findMany({
      where: { id: { in: rows.map(({ id }) => id) } },
      include: { item: stockItem, agreement: { select: { docNo: true } } },
      orderBy: { item: { code: 'asc' } },
    });
    return lines.map((line) => ({
      priceLineId: line.id,
      docNo: line.agreement.docNo,
      item: toStockItem(line.item),
      unitPrice: line.unitPrice.toFixed(),
    }));
  }

  /** Agreement yang masih bisa dipesan, terkunci supaya sisa qty-nya tidak dipakai dua kali. */
  async lockForOrder(tx: Tx, ctx: ActorContext, id: string): Promise<Full> {
    const row = await this.lock(tx, ctx, id);
    if (row.kind !== 'AGREEMENT' || row.status !== 'APPROVED' || !(await isValidToday(tx, row))) {
      throw new ConflictException({
        code: 'AGREEMENT_INACTIVE',
        message: `Agreement ${row.docNo} belum disetujui, sudah ditutup, atau di luar masa berlakunya`,
      });
    }
    return row;
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    { kind, lines, ...input }: CreatePriceAgreementDto,
  ): Promise<CreatedDocumentDto> {
    const data = await this.resolve(tx, ctx, kind, input, lines);
    const docNo =
      kind === 'AGREEMENT'
        ? await this.documents.nextSalesNumber(tx, ctx, 'AGREEMENT')
        : await this.documents.nextNumber(tx, ctx, 'PL', data.businessUnitId);
    const { id } = await tx.priceAgreement.create({
      data: { ...data, kind, docNo, organizationId: ctx.organizationId, createdBy: ctx.userId },
      select: { id: true },
    });
    await this.writeLines(tx, ctx, id, lines);
    await this.documents.record(tx, ctx, 'price_agreement', 'created', id, { docNo });
    return { id, docNo };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    { lines, ...input }: SavePriceAgreementDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertEditable(row.status);
    const data = await this.resolve(tx, ctx, row.kind as PriceKind, input, lines);
    if (data.businessUnitId !== row.businessUnitId) {
      throw invalid('SALES_TYPE_UNIT_FIXED', 'Tipe penjualan hanya bisa diganti di BU yang sama');
    }
    await tx.priceAgreementLine.deleteMany({ where: { agreementId: id } });
    await this.writeLines(tx, ctx, id, lines);
    await tx.priceAgreement.update({
      where: { id },
      data: { ...data, version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'price_agreement', 'updated', id);
  }

  async submit(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertEditable(row.status);
    const name = row.kind === 'AGREEMENT' ? 'Agreement' : 'Price list';
    await this.approvals.submit(tx, ctx, {
      docType: 'PL',
      docId: id,
      docNo: row.docNo,
      title: `${name} ${row.customer?.name ?? 'semua customer'}`.slice(0, 200),
      businessUnitId: row.businessUnitId,
      steps: [{ role: 'DIRECTOR' }],
    });
    await this.setStatus(tx, id, 'SUBMITTED');
  }

  withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'PL', id);
  }

  async close(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (row.status !== 'APPROVED') throw wrongStatus('Hanya harga yang berlaku yang bisa ditutup');
    await this.setStatus(tx, id, 'CLOSED');
    await this.documents.record(tx, ctx, 'price_agreement', 'closed', id);
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version?: number): Promise<Full> {
    await this.documents.lock(tx, 'price_agreement', id, version);
    const row = await tx.priceAgreement.findUniqueOrThrow({ where: { id }, select: full });
    assertCanActIn(ctx, row.businessUnitId);
    return row;
  }

  private async setStatus(tx: Tx, id: string, status: PriceStatus): Promise<void> {
    await tx.priceAgreement.update({
      where: { id },
      data: { status, version: { increment: 1 } },
    });
  }

  private async resolve(
    tx: Tx,
    ctx: ActorContext,
    kind: PriceKind,
    input: Omit<SavePriceAgreementDto, 'lines'>,
    lines: SavePriceAgreementDto['lines'],
  ) {
    const { salesType, customerId, validFrom, validUntil, customerPo, paymentTermId } = input;
    const { id: businessUnitId } = await unitOf(tx, salesType);
    assertCanActIn(ctx, businessUnitId);
    if (validUntil && validUntil < validFrom) {
      throw invalid('DATES_REVERSED', 'Tanggal berakhir tidak boleh sebelum tanggal mulai');
    }
    if (kind === 'AGREEMENT' && !(customerId && customerPo && paymentTermId && validUntil)) {
      throw invalid(
        'AGREEMENT_INCOMPLETE',
        'Agreement butuh customer, nomor PO atau kontrak, termin, dan tanggal berakhir',
      );
    }
    if (kind === 'PRICE_LIST' && (customerPo || paymentTermId || lines.some((l) => l.maxQty))) {
      throw invalid('PRICE_LIST_ONLY_PRICES', 'Price list hanya memuat harga, tanpa PO dan qty');
    }
    if (customerId) await this.records.requireActive(tx, 'customer', customerId);
    if (paymentTermId) await this.records.requireActive(tx, 'payment_term', paymentTermId);
    const itemIds = lines.map((line) => line.itemId);
    if (new Set(itemIds).size !== itemIds.length) {
      throw invalid('ITEM_DUPLICATE', 'Item yang sama cukup ditulis di satu baris');
    }
    if (
      (await tx.item.count({ where: { id: { in: itemIds }, active: true } })) !== itemIds.length
    ) {
      throw invalid('ITEM_UNKNOWN', 'Ada item yang tidak aktif');
    }
    return {
      salesType,
      businessUnitId,
      customerId: customerId ?? null,
      validFrom: new Date(validFrom),
      validUntil: validUntil ? new Date(validUntil) : null,
      customerPo: customerPo ?? null,
      paymentTermId: paymentTermId ?? null,
      notes: input.notes ?? null,
    };
  }

  private async writeLines(
    tx: Tx,
    { organizationId }: ActorContext,
    agreementId: string,
    lines: SavePriceAgreementDto['lines'],
  ): Promise<void> {
    await tx.priceAgreementLine.createMany({
      data: lines.map((line, index) => ({
        ...line,
        maxQty: line.maxQty ?? null,
        organizationId,
        agreementId,
        lineNo: index + 1,
      })),
    });
  }
}

/** Qty yang sudah dipesan per baris harga, tanpa SO yang dibatalkan dan tanpa `exceptOrderId`. */
export async function orderedQty(
  tx: Tx,
  source: 'agreement' | 'quotation',
  sourceId: string,
  exceptOrderId?: string,
): Promise<Map<string, Amount>> {
  const byAgreement = source === 'agreement';
  const rows = await tx.salesOrderLine.groupBy({
    by: [byAgreement ? 'agreementLineId' : 'quotationLineId'],
    where: {
      ...(byAgreement
        ? { agreementLine: { agreementId: sourceId } }
        : { quotationLine: { quotationId: sourceId } }),
      order: { status: { not: 'CANCELLED' }, ...(exceptOrderId && { id: { not: exceptOrderId } }) },
    },
    _sum: { qty: true },
  });
  return new Map(
    rows.map((row) => [
      ((row as { agreementLineId?: string }).agreementLineId ??
        (row as { quotationLineId?: string }).quotationLineId)!,
      row._sum.qty!,
    ]),
  );
}

async function isValidToday(
  tx: Tx,
  { validFrom, validUntil }: { validFrom: Date; validUntil: Date | null },
): Promise<boolean> {
  const now = new Date(await today(tx));
  return validFrom <= now && (!validUntil || validUntil >= now);
}

function commandsFor(ctx: ActorContext, row: Full, valid: boolean): PriceCommand[] {
  if (!ctx.buIds.includes(row.businessUnitId)) return [];
  const permissions = permissionsOf(ctx.roles);
  const manages = permissions.includes('price-agreement.create');
  const orders = permissions.includes('sales-order.create');
  return [
    ...(manages && EDITABLE.includes(row.status) ? (['update', 'submit'] as const) : []),
    ...(manages && row.status === 'SUBMITTED' ? (['withdraw'] as const) : []),
    ...(manages && row.status === 'APPROVED' ? (['close'] as const) : []),
    ...(orders && row.kind === 'AGREEMENT' && row.status === 'APPROVED' && valid
      ? (['order'] as const)
      : []),
  ];
}

function toRow(row: Row): PriceAgreementRowDto {
  return {
    id: row.id,
    docNo: row.docNo,
    kind: row.kind as PriceKind,
    status: row.status as PriceStatus,
    salesType: row.salesType as SalesType,
    customer: row.customer,
    validFrom: row.validFrom.toISOString().slice(0, 10),
    validUntil: row.validUntil?.toISOString().slice(0, 10) ?? null,
    version: row.version,
  };
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
