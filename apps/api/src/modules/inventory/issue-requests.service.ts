import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  type OnModuleInit,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { ApprovalService } from '../../platform/approval/approval.service.js';
import { assertCanActIn } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import {
  assertEditable,
  DocumentsService,
  EDITABLE,
  today,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { DepartmentAccess } from '../master-data/department-access.service.js';
import { assertReadable, assertRequester, readableGoods } from './goods-access.js';
import type {
  CreateIssueRequestDto,
  IssueGoodsDto,
  IssueRequestCommand,
  IssueRequestDetailDto,
  IssueRequestPageDto,
  IssueRequestRowDto,
  IssueRequestStatus,
  ListIssueRequestsQuery,
  ReturnOldPartDto,
  ReverseIssueDto,
} from './issue-requests.dto.js';
import { StockPostingService } from './stock-posting.service.js';
import { stockItem, toStockItem } from './stock-select.js';
import type { CreatedDocumentDto } from './transfers.dto.js';

/** Kode alasan untuk sparepart bekas (REQ-5.19). */
const OLD_PART_REASON = 'SP2ND';

const summary = {
  id: true,
  requestNo: true,
  status: true,
  purpose: true,
  needDate: true,
  requestedBy: true,
  createdAt: true,
  version: true,
  department: { select: { id: true, code: true, name: true, businessUnitId: true } },
  warehouse: { select: { id: true, code: true, name: true, businessUnitId: true } },
  requester: { select: { displayName: true } },
} as const satisfies Prisma.IssueRequestSelect;

const full = {
  ...summary,
  lines: {
    select: {
      id: true,
      item: stockItem,
      qtyRequested: true,
      qtyIssued: true,
      oldPartReturn: true,
      qtyOldReturned: true,
      notes: true,
    },
    orderBy: { lineNo: 'asc' },
  },
} as const satisfies Prisma.IssueRequestSelect;

type Row = Prisma.IssueRequestGetPayload<{ select: typeof summary }>;
type Full = Prisma.IssueRequestGetPayload<{ select: typeof full }>;

@Injectable()
export class IssueRequestsService implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(DepartmentAccess) private readonly departments: DepartmentAccess,
    @Inject(StockPostingService) private readonly stock: StockPostingService,
  ) {}

  onModuleInit(): void {
    const setStatus = async (tx: Tx, id: string, status: IssueRequestStatus) => {
      await tx.issueRequest.update({
        where: { id, status: 'SUBMITTED' },
        data: { status, version: { increment: 1 } },
      });
    };
    this.approvals.register('IQ', {
      onApproved: (tx, _, { docId }) => setStatus(tx, docId, 'APPROVED'),
      onRejected: (tx, _, { docId }) => setStatus(tx, docId, 'REJECTED'),
      onWithdrawn: (tx, _, { docId }) => setStatus(tx, docId, 'DRAFT'),
    });
  }

  async list(
    tx: Tx,
    ctx: ActorContext,
    query: ListIssueRequestsQuery,
  ): Promise<IssueRequestPageDto> {
    const { search, status, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.IssueRequestWhereInput = {
      AND: [
        readable(ctx),
        search
          ? {
              OR: [
                { requestNo: contains },
                { purpose: contains },
                { lines: { some: { item: { OR: [{ code: contains }, { name: contains }] } } } },
              ],
            }
          : {},
      ],
      ...(status && { status }),
    };
    const rows = await tx.issueRequest.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.issueRequest.count({ where }) };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<IssueRequestDetailDto> {
    const decidableStepId = await this.approvals.decidableStepOf(tx, ctx, id);
    const visible = await tx.issueRequest.count({ where: { AND: [{ id }, readable(ctx)] } });
    assertReadable(visible > 0, decidableStepId);
    const row = await tx.issueRequest.findUniqueOrThrow({ where: { id }, select: full });
    const issues = await issuesOf(tx, id);
    return {
      ...toRow(row),
      lines: row.lines.map((line) => ({
        ...line,
        item: toStockItem(line.item),
        qtyRequested: line.qtyRequested.toFixed(),
        qtyIssued: line.qtyIssued.toFixed(),
        qtyOldReturned: line.qtyOldReturned.toFixed(),
      })),
      issues,
      commands: commandsFor(ctx, row, issues.length > 0),
      decidableStepId,
      approvals: await this.approvals.history(tx, 'IQ', id),
    };
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    { lines, ...input }: CreateIssueRequestDto,
  ): Promise<CreatedDocumentDto> {
    const { businessUnitId, data } = await this.resolve(tx, ctx, input, lines);
    const requestNo = await this.documents.nextNumber(tx, ctx, 'IQ', businessUnitId);
    const { organizationId } = ctx;
    const { id } = await tx.issueRequest.create({
      data: { ...data, requestNo, organizationId, requestedBy: ctx.userId },
      select: { id: true },
    });
    await this.writeLines(tx, ctx, id, lines);
    await this.documents.record(tx, ctx, 'issue_request', 'created', id, { requestNo });
    return { id, docNo: requestNo };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    { lines, ...input }: CreateIssueRequestDto,
  ): Promise<void> {
    const request = await this.lock(tx, id, version);
    assertRequester(ctx, request.requestedBy);
    assertEditable(request.status);
    const { data } = await this.resolve(tx, ctx, input, lines);
    if (data.warehouseId !== request.warehouse.id) {
      const { businessUnitId } = request.warehouse;
      const next = await tx.warehouse.findUniqueOrThrow({ where: { id: data.warehouseId } });
      // Nomornya memuat kode BU.
      if (next.businessUnitId !== businessUnitId) {
        throw invalid('WAREHOUSE_UNIT_FIXED', 'Gudang hanya bisa diganti di BU yang sama');
      }
    }
    await tx.issueRequest.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
    await tx.issueRequestLine.deleteMany({ where: { requestId: id } });
    await this.writeLines(tx, ctx, id, lines);
    await this.documents.record(tx, ctx, 'issue_request', 'updated', id);
  }

  /** REQ-5.14. */
  async submit(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const request = await this.lock(tx, id, version);
    assertRequester(ctx, request.requestedBy);
    assertEditable(request.status);
    await this.departments.requireMember(tx, ctx, request.department.id);
    await this.approvals.submit(tx, ctx, {
      docType: 'IQ',
      docId: id,
      docNo: request.requestNo,
      title: `Permintaan barang ${request.department.name}: ${request.purpose}`.slice(0, 200),
      businessUnitId: request.department.businessUnitId,
      steps: [
        {
          role: 'DEPT_SUPERVISOR',
          assigneeId: await this.departments.supervisorOf(tx, request.department.id),
        },
      ],
    });
    await this.setStatus(tx, id, 'SUBMITTED');
  }

  withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'IQ', id);
  }

  /** REQ-5.16 s.d. REQ-5.18. Boleh sebagian, dari beberapa lokasi, dan berkali-kali. */
  async issue(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, lines }: IssueGoodsDto,
  ): Promise<void> {
    const request = await this.lockForWarehouse(tx, ctx, id, version);
    if (request.status !== 'APPROVED') {
      throw wrongStatus('Barang hanya bisa dikeluarkan untuk permintaan yang sudah disetujui');
    }
    const balances = await tx.stockBalance.findMany({
      where: {
        id: { in: lines.map((line) => line.balanceId) },
        location: { warehouseId: request.warehouse.id },
      },
    });
    const moves = lines.map(({ lineId, balanceId, qty }) => {
      const line = request.lines.find((row) => row.id === lineId);
      const balance = balances.find((row) => row.id === balanceId);
      if (!line || !balance || balance.itemId !== line.item.id) {
        throw invalid('STOCK_MISMATCH', 'Stok yang dipilih harus item yang diminta, di gudang ini');
      }
      return { line, balance, qty };
    });
    for (const line of request.lines) {
      const issued = moves
        .filter((move) => move.line.id === line.id)
        .reduce((sum, move) => sum.plus(move.qty), line.qtyIssued);
      if (issued.greaterThan(line.qtyRequested)) {
        throw new ConflictException({
          code: 'ISSUE_EXCEEDS',
          message: `Qty keluar ${line.item.code} melebihi qty permintaan`,
        });
      }
      await tx.issueRequestLine.update({ where: { id: line.id }, data: { qtyIssued: issued } });
    }
    await this.stock.post(tx, ctx, {
      txnDate: await today(tx),
      source: sourceOf(request),
      moves: moves.map(({ balance, qty }) => ({
        txnType: 'ISSUE',
        itemId: balance.itemId,
        qty,
        locationId: balance.locationId,
        binId: balance.binId,
        lotId: balance.lotId,
        ownerCustomerId: balance.ownerCustomerId,
        departmentId: request.department.id,
      })),
    });
    await this.refreshStatus(tx, id);
    await this.documents.record(tx, ctx, 'issue_request', 'issued', id);
  }

  /** Membatalkan pengeluaran yang salah atau barang yang tidak jadi dipakai. */
  async reverseIssue(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, transactionId, qty, reason }: ReverseIssueDto,
  ): Promise<void> {
    const request = await this.lockForWarehouse(tx, ctx, id, version);
    const issued = await tx.stockLedger.findFirst({
      where: { id: transactionId, sourceType: 'IQ', sourceId: id, txnType: 'ISSUE' },
    });
    const line = request.lines.find((row) => row.item.id === issued?.itemId);
    if (!issued || !line) {
      throw invalid('TRANSACTION_UNKNOWN', 'Pengeluaran ini bukan bagian dari permintaan');
    }
    await this.stock.reverse(tx, ctx, {
      txnDate: await today(tx),
      source: sourceOf(request),
      reference: reason,
      entries: [{ ledgerId: transactionId, qty }],
    });
    const remaining = line.qtyIssued.minus(qty);
    if (remaining.lessThan(line.qtyOldReturned)) {
      throw new ConflictException({
        code: 'OLD_PART_ALREADY_RETURNED',
        message: 'Sparepart bekas untuk barang ini sudah diterima',
      });
    }
    await tx.issueRequestLine.update({ where: { id: line.id }, data: { qtyIssued: remaining } });
    await this.refreshStatus(tx, id);
    await this.documents.record(tx, ctx, 'issue_request', 'issue_reversed', id, { qty, reason });
  }

  /** REQ-5.19. Boleh setelah permintaannya selesai atau ditutup. */
  async returnOldPart(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, lineId, qty, reference: note, ...place }: ReturnOldPartDto,
  ): Promise<void> {
    const request = await this.lockForWarehouse(tx, ctx, id, version);
    const line = request.lines.find((row) => row.id === lineId);
    if (!line?.oldPartReturn) {
      throw invalid('OLD_PART_NOT_EXPECTED', 'Baris ini tidak meminta sparepart bekas');
    }
    const returned = line.qtyOldReturned.plus(qty);
    if (returned.greaterThan(line.qtyIssued)) {
      throw new ConflictException({
        code: 'OLD_PART_EXCEEDS',
        message: 'Sparepart bekas melebihi jumlah yang sudah dikeluarkan',
      });
    }
    const location = await tx.location.findFirst({
      where: { id: place.locationId, warehouseId: request.warehouse.id, type: 'SPAREPART_2ND' },
    });
    if (!location) {
      throw invalid('PLACE_UNKNOWN', 'Sparepart bekas harus masuk lokasi sparepart bekas');
    }
    const reason = await tx.reasonCode.findFirst({ where: { code: OLD_PART_REASON } });
    if (!reason) {
      throw new ConflictException({
        code: 'REASON_MISSING',
        message: `Kode alasan ${OLD_PART_REASON} belum ada. Hubungi Master Data.`,
      });
    }
    await tx.issueRequestLine.update({
      where: { id: lineId },
      data: { qtyOldReturned: returned },
    });
    await this.stock.post(tx, ctx, {
      txnDate: await today(tx),
      source: sourceOf(request),
      moves: [
        {
          ...place,
          txnType: 'MISC_IN',
          itemId: line.item.id,
          qty,
          reasonCodeId: reason.id,
          reference: note,
        },
      ],
    });
    await this.touch(tx, id);
    await this.documents.record(tx, ctx, 'issue_request', 'old_part_returned', id, { qty });
  }

  /** REQ-5.18: sisa yang tidak dipenuhi ditutup oleh pengaju atau gudang. */
  async close(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const request = await this.lock(tx, id, version);
    const canStore = permissionsOf(ctx.roles).includes('stock.post');
    if (canStore) assertCanActIn(ctx, request.warehouse.businessUnitId);
    else assertRequester(ctx, request.requestedBy);
    if (request.status !== 'APPROVED') {
      throw wrongStatus('Hanya permintaan yang disetujui dan belum selesai yang bisa ditutup');
    }
    await this.setStatus(tx, id, 'CLOSED');
    await this.documents.record(tx, ctx, 'issue_request', 'closed', id);
  }

  private async lock(tx: Tx, id: string, version: number): Promise<Full> {
    await this.documents.lock(tx, 'issue_request', id, version);
    return tx.issueRequest.findUniqueOrThrow({ where: { id }, select: full });
  }

  private async lockForWarehouse(tx: Tx, ctx: ActorContext, id: string, version: number) {
    const request = await this.lock(tx, id, version);
    assertCanActIn(ctx, request.warehouse.businessUnitId);
    return request;
  }

  private async setStatus(tx: Tx, id: string, status: IssueRequestStatus): Promise<void> {
    await tx.issueRequest.update({
      where: { id },
      data: { status, version: { increment: 1 } },
    });
  }

  private async touch(tx: Tx, id: string): Promise<void> {
    await tx.issueRequest.update({ where: { id }, data: { version: { increment: 1 } } });
  }

  /** Selesai bila semua baris penuh. Yang sudah ditutup tetap ditutup. */
  private async refreshStatus(tx: Tx, id: string): Promise<void> {
    const { status, lines } = await tx.issueRequest.findUniqueOrThrow({
      where: { id },
      select: full,
    });
    if (status === 'CLOSED') return this.touch(tx, id);
    const complete = lines.every((line) => line.qtyIssued.equals(line.qtyRequested));
    await this.setStatus(tx, id, complete ? 'ISSUED' : 'APPROVED');
  }

  private async resolve(
    tx: Tx,
    ctx: ActorContext,
    input: Omit<CreateIssueRequestDto, 'lines'>,
    lines: CreateIssueRequestDto['lines'],
  ) {
    const department = await this.departments.requireMember(tx, ctx, input.departmentId);
    const warehouse = await tx.warehouse.findUnique({ where: { id: input.warehouseId } });
    if (!warehouse?.active)
      throw invalid('WAREHOUSE_UNKNOWN', 'Gudang tidak dikenal atau nonaktif');
    assertCanActIn(ctx, warehouse.businessUnitId);
    if (department.businessUnitId && department.businessUnitId !== warehouse.businessUnitId) {
      throw invalid(
        'WAREHOUSE_UNIT_MISMATCH',
        'Gudangnya harus di BU departemen. Untuk barang di BU lain, minta gudang mentransfernya.',
      );
    }
    const itemIds = lines.map((line) => line.itemId);
    if (new Set(itemIds).size !== itemIds.length) {
      throw invalid('ITEM_DUPLICATE', 'Item yang sama cukup ditulis di satu baris');
    }
    const items = await tx.item.count({
      where: { id: { in: itemIds }, active: true, stockable: true },
    });
    if (items !== itemIds.length) {
      throw invalid('ITEM_NOT_STOCKABLE', 'Ada item yang bukan item stok atau tidak aktif');
    }
    return {
      businessUnitId: warehouse.businessUnitId,
      data: {
        departmentId: input.departmentId,
        warehouseId: input.warehouseId,
        purpose: input.purpose,
        needDate: input.needDate ? new Date(input.needDate) : null,
      },
    };
  }

  private async writeLines(
    tx: Tx,
    ctx: ActorContext,
    requestId: string,
    lines: CreateIssueRequestDto['lines'],
  ): Promise<void> {
    await tx.issueRequestLine.createMany({
      data: lines.map((line, index) => ({
        ...line,
        notes: line.notes ?? null,
        organizationId: ctx.organizationId,
        requestId,
        lineNo: index + 1,
      })),
    });
  }
}

const sourceOf = ({ id, requestNo }: Row) => ({ type: 'IQ', id, no: requestNo });

function readable(ctx: ActorContext): Prisma.IssueRequestWhereInput {
  const { own, units } = readableGoods(ctx);
  // Draft hanya urusan pengajunya.
  return units ? { OR: [own, { warehouse: units, status: { not: 'DRAFT' } }] } : own;
}

async function issuesOf(tx: Tx, requestId: string) {
  const rows = await tx.stockLedger.findMany({
    where: { sourceType: 'IQ', sourceId: requestId, txnType: 'ISSUE' },
    select: {
      id: true,
      txnNo: true,
      txnDate: true,
      qty: true,
      item: stockItem,
      reversals: { select: { qty: true } },
    },
    orderBy: { id: 'asc' },
  });
  return rows
    .map(({ reversals, qty, ...row }) => ({
      ...row,
      txnDate: row.txnDate.toISOString().slice(0, 10),
      item: toStockItem(row.item),
      left: reversals.reduce((sum, reversal) => sum.minus(reversal.qty), new Decimal(qty).abs()),
    }))
    .filter(({ left }) => left.greaterThan(0))
    .map(({ left, ...row }) => ({ ...row, qty: left.toFixed() }));
}

function commandsFor(ctx: ActorContext, row: Full, issued: boolean): IssueRequestCommand[] {
  const permissions = permissionsOf(ctx.roles);
  const mine = row.requestedBy === ctx.userId && permissions.includes('goods-request.create');
  const stores =
    permissions.includes('stock.post') && ctx.buIds.includes(row.warehouse.businessUnitId);
  const oldPart = row.lines.some(
    (line) => line.oldPartReturn && line.qtyOldReturned.lessThan(line.qtyIssued),
  );
  return [
    ...(mine && EDITABLE.includes(row.status) ? (['update', 'submit'] as const) : []),
    ...(mine && row.status === 'SUBMITTED' ? (['withdraw'] as const) : []),
    ...(stores && row.status === 'APPROVED' ? (['issue'] as const) : []),
    ...(stores && oldPart ? (['return-old-part'] as const) : []),
    ...(stores && issued ? (['reverse-issue'] as const) : []),
    ...((mine || stores) && row.status === 'APPROVED' ? (['close'] as const) : []),
  ];
}

function toRow(row: Row): IssueRequestRowDto {
  const pick = ({ id, code, name }: { id: string; code: string; name: string }) => ({
    id,
    code,
    name,
  });
  return {
    id: row.id,
    requestNo: row.requestNo,
    status: row.status as IssueRequestStatus,
    department: pick(row.department),
    warehouse: pick(row.warehouse),
    purpose: row.purpose,
    needDate: row.needDate?.toISOString().slice(0, 10) ?? null,
    requestedBy: row.requester.displayName,
    createdAt: row.createdAt,
    version: row.version,
  };
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
