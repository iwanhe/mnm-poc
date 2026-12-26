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
import {
  assertEditable,
  DocumentsService,
  EDITABLE,
  today,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { DepartmentAccess } from '../master-data/department-access.service.js';
import { assertReadable, assertRequester, readableGoods } from './goods-access.js';
import { StockPostingService } from './stock-posting.service.js';
import { stockBalance, toBalance } from './stock-select.js';
import type { StockMove } from './stock.types.js';
import type {
  CreateToolLoanDto,
  ListToolLoansQuery,
  ToolLoanCommand,
  ToolLoanDetailDto,
  ToolLoanPageDto,
  ToolLoanRowDto,
  ToolLoanStatus,
} from './tool-loans.dto.js';
import type { CreatedDocumentDto } from './transfers.dto.js';

const summary = {
  id: true,
  loanNo: true,
  status: true,
  borrowerName: true,
  plannedReturnDate: true,
  actualReturnDate: true,
  requestedBy: true,
  version: true,
  department: { select: { id: true, code: true, name: true, businessUnitId: true } },
  fromLocation: {
    select: {
      id: true,
      code: true,
      name: true,
      warehouse: { select: { id: true, code: true, businessUnitId: true } },
    },
  },
  requester: { select: { displayName: true } },
} as const satisfies Prisma.ToolLoanSelect;

const full = {
  ...summary,
  returnNote: true,
  lines: {
    select: { qty: true, conditionNote: true, balance: { select: stockBalance } },
    orderBy: { lineNo: 'asc' },
  },
} as const satisfies Prisma.ToolLoanSelect;

type Row = Prisma.ToolLoanGetPayload<{ select: typeof summary }>;
type Full = Prisma.ToolLoanGetPayload<{ select: typeof full }>;

/** Tools yang dipinjam tetap milik gudang: stoknya hanya pindah lokasi, tanpa jurnal. */
@Injectable()
export class ToolLoansService implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(DepartmentAccess) private readonly departments: DepartmentAccess,
    @Inject(StockPostingService) private readonly stock: StockPostingService,
  ) {}

  onModuleInit(): void {
    const setStatus = async (tx: Tx, id: string, status: ToolLoanStatus) => {
      await tx.toolLoan.update({
        where: { id, status: 'SUBMITTED' },
        data: { status, version: { increment: 1 } },
      });
    };
    this.approvals.register('TL', {
      onApproved: (tx, _, { docId }) => setStatus(tx, docId, 'APPROVED'),
      onRejected: (tx, _, { docId }) => setStatus(tx, docId, 'REJECTED'),
      onWithdrawn: (tx, _, { docId }) => setStatus(tx, docId, 'DRAFT'),
    });
  }

  async list(tx: Tx, ctx: ActorContext, query: ListToolLoansQuery): Promise<ToolLoanPageDto> {
    const { search, status, overdue, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const now = await today(tx);
    const late: Prisma.ToolLoanWhereInput = {
      status: 'BORROWED',
      plannedReturnDate: { lt: new Date(now) },
    };
    const where: Prisma.ToolLoanWhereInput = {
      AND: [
        readable(ctx),
        search
          ? {
              OR: [
                { loanNo: contains },
                { borrowerName: contains },
                { lines: { some: { balance: { item: { name: contains } } } } },
              ],
            }
          : {},
        overdue === undefined ? {} : overdue ? late : { NOT: late },
      ],
      ...(status && { status }),
    };
    const rows = await tx.toolLoan.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return {
      items: rows.map((row) => toRow(row, now)),
      total: await tx.toolLoan.count({ where }),
    };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<ToolLoanDetailDto> {
    const decidableStepId = await this.approvals.decidableStepOf(tx, ctx, id);
    const visible = await tx.toolLoan.count({ where: { AND: [{ id }, readable(ctx)] } });
    assertReadable(visible > 0, decidableStepId);
    const row = await tx.toolLoan.findUniqueOrThrow({ where: { id }, select: full });
    return {
      ...toRow(row, await today(tx)),
      returnNote: row.returnNote,
      lines: row.lines.map(({ balance, qty, conditionNote }) => ({
        balance: toBalance(balance),
        qty: qty.toFixed(),
        conditionNote,
      })),
      commands: commandsFor(ctx, row),
      decidableStepId,
      approvals: await this.approvals.history(tx, 'TL', id),
    };
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    { lines, ...input }: CreateToolLoanDto,
  ): Promise<CreatedDocumentDto> {
    const { businessUnitId, data } = await this.resolve(tx, ctx, input, lines);
    const loanNo = await this.documents.nextNumber(tx, ctx, 'TL', businessUnitId);
    const { organizationId } = ctx;
    const { id } = await tx.toolLoan.create({
      data: { ...data, loanNo, organizationId, requestedBy: ctx.userId },
      select: { id: true },
    });
    await this.writeLines(tx, ctx, id, lines);
    await this.documents.record(tx, ctx, 'tool_loan', 'created', id, { loanNo });
    return { id, docNo: loanNo };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    { lines, ...input }: CreateToolLoanDto,
  ): Promise<void> {
    const loan = await this.lock(tx, id, version);
    assertRequester(ctx, loan.requestedBy);
    assertEditable(loan.status);
    const { businessUnitId, data } = await this.resolve(tx, ctx, input, lines);
    if (businessUnitId !== loan.fromLocation.warehouse.businessUnitId) {
      throw invalid('WAREHOUSE_UNIT_FIXED', 'Tools hanya bisa diganti di BU yang sama');
    }
    await tx.toolLoan.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
    await tx.toolLoanLine.deleteMany({ where: { loanId: id } });
    await this.writeLines(tx, ctx, id, lines);
    await this.documents.record(tx, ctx, 'tool_loan', 'updated', id);
  }

  async submit(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const loan = await this.lock(tx, id, version);
    assertRequester(ctx, loan.requestedBy);
    assertEditable(loan.status);
    await this.departments.requireMember(tx, ctx, loan.department.id);
    await this.approvals.submit(tx, ctx, {
      docType: 'TL',
      docId: id,
      docNo: loan.loanNo,
      title: `Pinjam tools ${loan.department.name}: ${loan.lines
        .map(({ balance }) => balance.item.name)
        .join(', ')}`.slice(0, 200),
      businessUnitId: loan.department.businessUnitId,
      steps: [
        {
          role: 'DEPT_SUPERVISOR',
          assigneeId: await this.departments.supervisorOf(tx, loan.department.id),
        },
      ],
    });
    await this.setStatus(tx, ctx, id, 'SUBMITTED');
  }

  withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'TL', id);
  }

  /** REQ-5.20. */
  async lend(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const loan = await this.lock(tx, id, version);
    assertCanActIn(ctx, loan.fromLocation.warehouse.businessUnitId);
    if (loan.status !== 'APPROVED') {
      throw wrongStatus('Tools hanya bisa diserahkan setelah peminjamannya disetujui');
    }
    const borrowed = await loanPlace(tx, loan);
    await this.stock.post(tx, ctx, {
      txnDate: await today(tx),
      source: sourceOf(loan),
      moves: loan.lines.map((line) => ({ ...moveOf(line, placeOf(line)), to: borrowed })),
    });
    await this.setStatus(tx, ctx, id, 'BORROWED');
  }

  /** REQ-5.21. Semua tools kembali bersamaan; yang hilang atau rusak dikeluarkan terpisah. */
  async return(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    note: string | null,
  ): Promise<void> {
    const loan = await this.lock(tx, id, version);
    assertCanActIn(ctx, loan.fromLocation.warehouse.businessUnitId);
    if (loan.status !== 'BORROWED') throw wrongStatus('Tools ini tidak sedang dipinjam');
    const borrowed = await loanPlace(tx, loan);
    const txnDate = await today(tx);
    await this.stock.post(tx, ctx, {
      txnDate,
      source: sourceOf(loan),
      moves: loan.lines.map((line) => ({ ...moveOf(line, borrowed), to: placeOf(line) })),
    });
    await this.setStatus(tx, ctx, id, 'RETURNED', {
      actualReturnDate: new Date(txnDate),
      returnNote: note,
    });
  }

  /** Disetujui tetapi tidak jadi dipinjam. */
  async cancel(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const loan = await this.lock(tx, id, version);
    if (permissionsOf(ctx.roles).includes('stock.post')) {
      assertCanActIn(ctx, loan.fromLocation.warehouse.businessUnitId);
    } else {
      assertRequester(ctx, loan.requestedBy);
    }
    if (loan.status !== 'APPROVED') {
      throw wrongStatus(
        'Hanya peminjaman yang disetujui dan belum diserahkan yang bisa dibatalkan',
      );
    }
    await this.setStatus(tx, ctx, id, 'CANCELLED');
  }

  private async lock(tx: Tx, id: string, version: number): Promise<Full> {
    await this.documents.lock(tx, 'tool_loan', id, version);
    return tx.toolLoan.findUniqueOrThrow({ where: { id }, select: full });
  }

  private async setStatus(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    status: ToolLoanStatus,
    data: { actualReturnDate?: Date; returnNote?: string | null } = {},
  ): Promise<void> {
    await tx.toolLoan.update({
      where: { id },
      data: { ...data, status, version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'tool_loan', status.toLowerCase(), id);
  }

  private async resolve(
    tx: Tx,
    ctx: ActorContext,
    input: Omit<CreateToolLoanDto, 'lines'>,
    lines: CreateToolLoanDto['lines'],
  ) {
    const department = await this.departments.requireMember(tx, ctx, input.departmentId);
    const balances = await tx.stockBalance.findMany({
      where: { id: { in: lines.map((line) => line.balanceId) } },
      select: {
        ownerCustomerId: true,
        location: { select: { id: true, warehouse: { select: { businessUnitId: true } } } },
      },
    });
    const from = balances[0]?.location;
    if (!from || balances.length !== lines.length) {
      throw invalid('LINES_INVALID', 'Ada baris yang saldonya tidak dikenal atau dipilih dua kali');
    }
    if (balances.some(({ location }) => location.id !== from.id)) {
      throw invalid('MIXED_LOCATIONS', 'Semua tools harus berasal dari lokasi yang sama');
    }
    if (balances.some(({ ownerCustomerId }) => ownerCustomerId)) {
      throw invalid('CUSTOMER_STOCK', 'Stok milik customer tidak bisa dipinjam');
    }
    const { businessUnitId } = from.warehouse;
    assertCanActIn(ctx, businessUnitId);
    if (department.businessUnitId && department.businessUnitId !== businessUnitId) {
      throw invalid('WAREHOUSE_UNIT_MISMATCH', 'Tools harus berasal dari gudang di BU departemen');
    }
    return {
      businessUnitId,
      data: {
        departmentId: input.departmentId,
        fromLocationId: from.id,
        borrowerName: input.borrowerName,
        plannedReturnDate: new Date(input.plannedReturnDate),
      },
    };
  }

  private async writeLines(
    tx: Tx,
    ctx: ActorContext,
    loanId: string,
    lines: CreateToolLoanDto['lines'],
  ): Promise<void> {
    await tx.toolLoanLine.createMany({
      data: lines.map(({ balanceId, qty, conditionNote = null }, index) => ({
        organizationId: ctx.organizationId,
        loanId,
        lineNo: index + 1,
        balanceId,
        qty,
        conditionNote,
      })),
    });
  }
}

type Line = Full['lines'][number];
interface Place {
  locationId: string;
  binId: string | null;
}

const placeOf = ({ balance }: Line): Place => ({
  locationId: balance.location.id,
  binId: balance.bin?.id ?? null,
});

const moveOf = ({ balance, qty }: Line, from: Place): StockMove => ({
  ...from,
  txnType: 'TRANSFER_OUT',
  itemId: balance.item.id,
  qty: qty.toFixed(),
  lotId: balance.lot?.id,
});

async function loanPlace(tx: Tx, { fromLocation: { warehouse } }: Row): Promise<Place> {
  const location = await tx.location.findFirst({
    where: { warehouseId: warehouse.id, type: 'DEPT_LOAN', binControl: false },
    orderBy: { code: 'asc' },
  });
  if (!location) {
    throw new ConflictException({
      code: 'LOAN_LOCATION_MISSING',
      message: `Gudang ${warehouse.code} belum punya lokasi peminjaman. Hubungi Master Data.`,
    });
  }
  return { locationId: location.id, binId: null };
}

const sourceOf = ({ id, loanNo }: Row) => ({ type: 'TL', id, no: loanNo });

function readable(ctx: ActorContext): Prisma.ToolLoanWhereInput {
  const { own, units } = readableGoods(ctx);
  return units
    ? { OR: [own, { fromLocation: { warehouse: units }, status: { not: 'DRAFT' } }] }
    : own;
}

function commandsFor(ctx: ActorContext, row: Row): ToolLoanCommand[] {
  const permissions = permissionsOf(ctx.roles);
  const mine = row.requestedBy === ctx.userId && permissions.includes('goods-request.create');
  const stores =
    permissions.includes('stock.post') &&
    ctx.buIds.includes(row.fromLocation.warehouse.businessUnitId);
  return [
    ...(mine && EDITABLE.includes(row.status) ? (['update', 'submit'] as const) : []),
    ...(mine && row.status === 'SUBMITTED' ? (['withdraw'] as const) : []),
    ...((mine || stores) && row.status === 'APPROVED' ? (['cancel'] as const) : []),
    ...(stores && row.status === 'APPROVED' ? (['lend'] as const) : []),
    ...(stores && row.status === 'BORROWED' ? (['return'] as const) : []),
  ];
}

function toRow(row: Row, now: string): ToolLoanRowDto {
  const { department, fromLocation } = row;
  const planned = row.plannedReturnDate.toISOString().slice(0, 10);
  return {
    id: row.id,
    loanNo: row.loanNo,
    status: row.status as ToolLoanStatus,
    department: { id: department.id, code: department.code, name: department.name },
    fromLocation: { id: fromLocation.id, code: fromLocation.code, name: fromLocation.name },
    borrowerName: row.borrowerName,
    plannedReturnDate: planned,
    actualReturnDate: row.actualReturnDate?.toISOString().slice(0, 10) ?? null,
    overdue: row.status === 'BORROWED' && planned < now,
    requestedBy: row.requester.displayName,
    version: row.version,
  };
}

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
