import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import {
  documentNotFound,
  DocumentsService,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { lineAmount, totalOf } from '../../platform/money/amounts.js';
import { reference, stockItem, toStockItem } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { MasterRecords } from '../master-data/master-records.service.js';
import { BudgetControl } from './budget-control.service.js';
import { additionsOf } from './contract-additions.js';
import { type BudgetStatus, PROJECT_COST_TYPES } from './project-budgets.dto.js';
import type {
  BoqLineInput,
  CostControlLineDto,
  CreateProjectDto,
  CreateWbsDto,
  ListProjectsQuery,
  ProjectCommand,
  ProjectContentDto,
  ProjectDetailDto,
  ProjectPageDto,
  ProjectRowDto,
  ProjectSourceDto,
  ProjectStatus,
} from './projects.dto.js';
import { compareCodes, leavesOf, losingProjects } from './wbs.js';

type Amount = InstanceType<typeof Decimal>;

/** BU yang mengerjakan proyek (K-05). */
const PROJECT_UNIT = 'ENG';
const MAX_LEVEL = 4;

const summary = {
  id: true,
  projectNo: true,
  status: true,
  name: true,
  customer: reference,
  startDate: true,
  endDate: true,
  contractValue: true,
  version: true,
} as const satisfies Prisma.ProjectSelect;

const full = {
  ...summary,
  businessUnitId: true,
  businessUnit: reference,
  quotation: { select: { id: true, quotationNo: true } },
  paymentTerm: reference,
  contractNo: true,
  contractDate: true,
  retentionPct: true,
  maintenanceMonths: true,
  notes: true,
  createdAt: true,
  creator: { select: { displayName: true } },
  wbs: {
    select: {
      id: true,
      code: true,
      name: true,
      parentId: true,
      contractAmount: true,
      _count: {
        select: {
          children: true,
          boqLines: true,
          budgetLines: true,
          requisitions: true,
          workOrders: true,
          progressClaimLines: true,
          projectEstimateLines: true,
        },
      },
    },
  },
  boqLines: {
    include: { wbs: { select: { code: true } }, item: stockItem, uom: reference },
    orderBy: { lineNo: 'asc' },
  },
  budgets: { include: { lines: true }, orderBy: { versionNo: 'desc' } },
} as const satisfies Prisma.ProjectSelect;

type Row = Prisma.ProjectGetPayload<{ select: typeof summary }>;
type Full = Prisma.ProjectGetPayload<{ select: typeof full }>;

/** Proyek Engineering: kontrak, WBS, dan BOQ. */
@Injectable()
export class ProjectsService {
  constructor(
    @Inject(BudgetControl) private readonly control: BudgetControl,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  async list(tx: Tx, ctx: ActorContext, query: ListProjectsQuery): Promise<ProjectPageDto> {
    const { search, status, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.ProjectWhereInput = {
      businessUnitId: readableBusinessUnits(ctx),
      ...(status && { status }),
      ...(search && {
        OR: [
          { projectNo: contains },
          { name: contains },
          { contractNo: contains },
          { customer: { name: contains } },
        ],
      }),
    };
    const rows = await tx.project.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    const losing = await this.losing(tx, ctx, rows);
    return {
      items: rows.map((row) => toRow(ctx, row, losing)),
      total: await tx.project.count({ where }),
    };
  }

  async sources(tx: Tx, ctx: ActorContext): Promise<ProjectSourceDto[]> {
    const rows = await tx.quotation.findMany({
      where: {
        status: 'ACCEPTED',
        additionalProjectId: null,
        inquiry: { businessUnitId: { in: [...ctx.buIds] }, businessUnit: { code: PROJECT_UNIT } },
        projects: { none: { status: { not: 'CANCELLED' } } },
        salesOrders: { none: { status: { not: 'CANCELLED' } } },
      },
      include: {
        inquiry: { include: { customer: { select: { name: true } } } },
        lines: { include: { inquiryLine: true }, orderBy: { lineNo: 'asc' } },
      },
      orderBy: { id: 'desc' },
    });
    return rows.map((row) => ({
      id: row.id,
      quotationNo: row.quotationNo,
      customer: row.inquiry.customer.name,
      description: row.lines.map(({ inquiryLine }) => inquiryLine.description).join(', '),
      amount: valueOf(row.lines).toFixed(),
    }));
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<ProjectDetailDto> {
    const row = await tx.project.findFirst({
      where: { id, businessUnitId: readableBusinessUnits(ctx) },
      select: full,
    });
    if (!row) throw documentNotFound();
    const priced = seesCost(ctx);
    const amount = (lines: { amount: Amount }[]) =>
      priced ? totalOf(lines.map((line) => line.amount)).toFixed(2) : null;
    const current = row.budgets.find(({ status }) => status === 'APPROVED');
    return {
      ...toRow(ctx, row, await this.losing(tx, ctx, [row])),
      businessUnit: row.businessUnit,
      quotation: { id: row.quotation.id, docNo: row.quotation.quotationNo },
      paymentTerm: row.paymentTerm,
      contractNo: row.contractNo,
      contractDate: isoDate(row.contractDate),
      retentionPct: row.retentionPct.toFixed(),
      maintenanceMonths: row.maintenanceMonths,
      notes: row.notes,
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      budget: current ? amount(current.lines) : null,
      wbs: row.wbs
        .sort((a, b) => compareCodes(a.code, b.code))
        .map(({ _count: used, contractAmount, ...wbs }) => ({
          ...wbs,
          leaf: used.children === 0,
          removable: used.children + usesOf({ _count: used, contractAmount }) === 0,
          budget: current ? amount(under(row, current.lines, wbs.code)) : null,
        })),
      boq: row.boqLines.map((line) => ({
        id: line.id,
        wbsId: line.wbsId,
        wbsCode: line.wbs.code,
        item: line.item && toStockItem(line.item),
        description: line.description,
        qty: line.qty.toFixed(),
        uom: line.uom,
        lengthMm: line.lengthMm?.toFixed() ?? null,
        widthMm: line.widthMm?.toFixed() ?? null,
        thicknessMm: line.thicknessMm?.toFixed() ?? null,
        density: line.density?.toFixed() ?? null,
        weightKg: weightOf(line),
      })),
      additions: (await additionsOf(tx, id)).map((addition) => ({
        ...addition,
        amount: priced ? addition.amount.toFixed(2) : null,
      })),
      budgets: row.budgets.map(({ id: budgetId, versionNo, status, reason, lines }) => ({
        id: budgetId,
        versionNo,
        status: status as BudgetStatus,
        reason,
        total: amount(lines),
      })),
      commands: commandsFor(ctx, row),
    };
  }

  private losing(tx: Tx, ctx: ActorContext, rows: Row[]): Promise<Set<string> | null> {
    return seesCost(ctx)
      ? losingProjects(
          tx,
          rows.map(({ id }) => id),
        )
      : Promise.resolve(null);
  }

  async costControl(tx: Tx, ctx: ActorContext, id: string): Promise<CostControlLineDto[]> {
    const found = await tx.project.count({
      where: { id, businessUnitId: readableBusinessUnits(ctx) },
    });
    if (found === 0) throw documentNotFound();
    return (await this.control.ofProject(tx, id))
      .sort(
        (a, b) =>
          compareCodes(a.code, b.code) ||
          PROJECT_COST_TYPES.indexOf(a.costType) - PROJECT_COST_TYPES.indexOf(b.costType),
      )
      .map((row) => ({
        wbsId: row.wbsId,
        wbsCode: row.code,
        wbsName: row.name,
        costType: row.costType,
        budget: row.budget.toFixed(2),
        committed: row.committed.toFixed(2),
        inStock: row.inStock.toFixed(2),
        actual: row.actual.toFixed(2),
        available: row.available.toFixed(2),
      }));
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    { quotationId, ...content }: CreateProjectDto,
  ): Promise<CreatedDocumentDto> {
    // Terkunci, supaya quotation yang sama tidak menjadi SO dan proyek bersamaan.
    await this.documents.lock(tx, 'quotation', quotationId);
    const quotation = await tx.quotation.findUniqueOrThrow({
      where: { id: quotationId },
      include: {
        inquiry: { include: { businessUnit: true } },
        lines: { include: { inquiryLine: true } },
        additionalProject: { select: { projectNo: true } },
        projects: { where: { status: { not: 'CANCELLED' } } },
        salesOrders: { where: { status: { not: 'CANCELLED' } } },
      },
    });
    const { inquiry, projects, salesOrders, additionalProject } = quotation;
    assertCanActIn(ctx, inquiry.businessUnitId);
    if (inquiry.businessUnit.code !== PROJECT_UNIT) {
      throw invalid('NOT_ENGINEERING', 'Proyek hanya untuk quotation Engineering');
    }
    if (quotation.status !== 'ACCEPTED') {
      throw wrongStatus('Proyek hanya dibuat dari quotation yang sudah diterima customer');
    }
    const used = additionalProject?.projectNo ?? projects[0]?.projectNo ?? salesOrders[0]?.orderNo;
    if (used) throw wrongStatus(`Quotation ini sudah dipakai ${used}`);
    await this.records.requireActive(tx, 'customer', inquiry.customerId);

    const projectNo = await this.documents.nextNumber(tx, ctx, 'PRJ', inquiry.businessUnitId);
    const { id } = await tx.project.create({
      data: {
        ...dataOf(content),
        organizationId: ctx.organizationId,
        projectNo,
        businessUnitId: inquiry.businessUnitId,
        quotationId,
        customerId: inquiry.customerId,
        paymentTermId: quotation.paymentTermId,
        contractValue: valueOf(quotation.lines),
        createdBy: ctx.userId,
      },
      select: { id: true },
    });
    await this.documents.record(tx, ctx, 'project', 'created', id, { projectNo });
    return { id, docNo: projectNo };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    content: ProjectContentDto,
  ): Promise<void> {
    const row = await this.lockOpen(tx, ctx, id, version);
    const data = dataOf(content);
    const fixed =
      data.contractNo === row.contractNo &&
      isoDate(data.contractDate) === isoDate(row.contractDate) &&
      row.retentionPct.equals(data.retentionPct) &&
      data.maintenanceMonths === row.maintenanceMonths;
    if (row.status !== 'PLANNING' && !fixed) {
      throw invalid('CONTRACT_FIXED', 'Isi kontrak tidak bisa diubah setelah anggaran disetujui');
    }
    await tx.project.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
    await this.documents.record(tx, ctx, 'project', 'updated', id);
  }

  async cancel(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    reason: string,
  ): Promise<void> {
    const row = await this.lockOpen(tx, ctx, id, version);
    if (row.status !== 'PLANNING') {
      throw wrongStatus('Proyek yang anggarannya sudah disetujui tidak bisa dibatalkan');
    }
    if (row.budgets.some(({ status }) => status === 'SUBMITTED')) {
      throw wrongStatus('Tarik dulu anggaran yang sedang diajukan');
    }
    await tx.project.update({
      where: { id },
      data: { status: 'CANCELLED', version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'project', 'cancelled', id, { reason });
  }

  async addWbs(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { parentId, name }: CreateWbsDto,
  ): Promise<void> {
    const row = await this.lockOpen(tx, ctx, id);
    const parent = parentId ? row.wbs.find((wbs) => wbs.id === parentId) : null;
    if (parent === undefined) throw invalid('WBS_UNKNOWN', 'Pekerjaan induknya tidak dikenal');
    if (parent && parent.code.split('.').length >= MAX_LEVEL) {
      throw invalid('WBS_TOO_DEEP', `WBS paling banyak ${MAX_LEVEL} tingkat`);
    }
    if (parent && usesOf(parent) > 0) {
      throw wrongStatus(
        `${parent.code} sudah punya nilai kontrak, BOQ, anggaran, PR, atau Work Order, jadi tidak bisa dirinci lagi`,
      );
    }
    const siblings = row.wbs.filter((wbs) => wbs.parentId === (parent?.id ?? null));
    const next = Math.max(0, ...siblings.map(({ code }) => Number(code.split('.').at(-1)))) + 1;
    const code = parent ? `${parent.code}.${next}` : String(next);
    await tx.wbs.create({
      data: {
        organizationId: ctx.organizationId,
        projectId: id,
        parentId: parent?.id ?? null,
        code,
        name,
      },
    });
    await this.documents.record(tx, ctx, 'project', 'wbs_added', id, { code, name });
  }

  async renameWbs(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    wbsId: string,
    name: string,
  ): Promise<void> {
    const { code } = wbsOf(await this.lockOpen(tx, ctx, id), wbsId);
    await tx.wbs.update({ where: { id: wbsId }, data: { name, version: { increment: 1 } } });
    await this.documents.record(tx, ctx, 'project', 'wbs_renamed', id, { code, name });
  }

  async removeWbs(tx: Tx, ctx: ActorContext, id: string, wbsId: string): Promise<void> {
    const wbs = wbsOf(await this.lockOpen(tx, ctx, id), wbsId);
    if (wbs._count.children + usesOf(wbs) > 0) {
      throw wrongStatus(
        `${wbs.code} masih punya nilai kontrak, BOQ, anggaran, PR, Work Order, atau pekerjaan di bawahnya`,
      );
    }
    await tx.wbs.delete({ where: { id: wbsId } });
    await this.documents.record(tx, ctx, 'project', 'wbs_removed', id, { code: wbs.code });
  }

  async saveBoq(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    lines: BoqLineInput[],
  ): Promise<void> {
    await this.lockOpen(tx, ctx, id, version);
    const leaves = await leavesOf(tx, id);
    for (const { wbsId, itemId, uomId, ...line } of lines) {
      if (!leaves.has(wbsId)) throw notLeaf();
      const sizes = [line.lengthMm, line.widthMm, line.thicknessMm, line.density];
      if (new Set(sizes.map((size) => size === null)).size > 1) {
        throw invalid(
          'SIZE_INCOMPLETE',
          `Isi panjang, lebar, tebal, dan massa jenis ${line.description}, atau kosongkan semuanya`,
        );
      }
      await this.records.requireActive(tx, 'uom', uomId);
      if (itemId) await this.records.requireActive(tx, 'item', itemId);
    }
    await tx.boqLine.deleteMany({ where: { projectId: id } });
    await tx.boqLine.createMany({
      data: lines.map((line, index) => ({
        ...line,
        organizationId: ctx.organizationId,
        projectId: id,
        lineNo: index + 1,
      })),
    });
    await tx.project.update({ where: { id }, data: { version: { increment: 1 } } });
    await this.documents.record(tx, ctx, 'project', 'boq_saved', id, { lines: lines.length });
  }

  /** Proyek yang belum ditutup atau dibatalkan, terkunci. */
  private async lockOpen(tx: Tx, ctx: ActorContext, id: string, version?: number): Promise<Full> {
    await this.documents.lock(tx, 'project', id, version);
    const row = await tx.project.findUniqueOrThrow({ where: { id }, select: full });
    assertCanActIn(ctx, row.businessUnitId);
    if (!OPEN.includes(row.status)) throw wrongStatus('Proyek ini sudah ditutup atau dibatalkan');
    return row;
  }
}

export const OPEN: readonly string[] = ['PLANNING', 'ACTIVE'];

export const notLeaf = () =>
  invalid('WBS_NOT_LEAF', 'Pilih pekerjaan di tingkat terbawah WBS proyek ini');

const seesCost = (ctx: ActorContext) => permissionsOf(ctx.roles).includes('project-cost.read');

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

function dataOf({ contractDate, startDate, endDate, notes, ...content }: ProjectContentDto) {
  if (endDate < startDate) {
    throw invalid('DATES_INVALID', 'Tanggal selesai tidak boleh sebelum tanggal mulai');
  }
  return {
    ...content,
    contractDate: new Date(contractDate),
    startDate: new Date(startDate),
    endDate: new Date(endDate),
    notes: notes ?? null,
  };
}

const valueOf = (lines: { unitPrice: Amount; inquiryLine: { qty: Amount } }[]) =>
  totalOf(lines.map((line) => lineAmount(line.inquiryLine.qty, line.unitPrice)));

function wbsOf(row: Full, id: string): Full['wbs'][number] {
  const wbs = row.wbs.find((line) => line.id === id);
  if (!wbs) throw documentNotFound();
  return wbs;
}

/** Baris anggaran pekerjaan ini dan semua di bawahnya. */
function under<T extends { wbsId: string }>(row: Full, lines: T[], code: string): T[] {
  const ids = new Set(
    row.wbs.filter((wbs) => wbs.code === code || wbs.code.startsWith(`${code}.`)).map((w) => w.id),
  );
  return lines.filter(({ wbsId }) => ids.has(wbsId));
}

/** Berat dari dimensi dan massa jenis (FPM F-01): mm3 menjadi m3, kali kg per m3, kali qty. */
function weightOf({ lengthMm, widthMm, thicknessMm, density, qty }: Full['boqLines'][number]) {
  if (!lengthMm || !widthMm || !thicknessMm || !density) return null;
  return lengthMm
    .times(widthMm)
    .times(thicknessMm)
    .dividedBy(1_000_000_000)
    .times(density)
    .times(qty)
    .toDecimalPlaces(3)
    .toFixed();
}

function commandsFor(ctx: ActorContext, row: Full): ProjectCommand[] {
  const manages =
    permissionsOf(ctx.roles).includes('project.manage') && ctx.buIds.includes(row.businessUnitId);
  if (!manages || !OPEN.includes(row.status)) return [];
  const preparing = row.budgets.find(({ status }) => PREPARING.includes(status));
  return [
    'update',
    'plan',
    ...(row.status === 'PLANNING' && preparing?.status !== 'SUBMITTED'
      ? (['cancel'] as const)
      : []),
    ...(!preparing && row.wbs.length > 0 ? (['budget'] as const) : []),
  ];
}

const PREPARING: readonly string[] = ['DRAFT', 'SUBMITTED', 'REJECTED'];

const toRow = (ctx: ActorContext, row: Row, losing: Set<string> | null): ProjectRowDto => ({
  id: row.id,
  projectNo: row.projectNo,
  status: row.status as ProjectStatus,
  name: row.name,
  customer: row.customer,
  startDate: isoDate(row.startDate),
  endDate: isoDate(row.endDate),
  contractValue: seesCost(ctx) ? row.contractValue.toFixed(2) : null,
  losing: losing && losing.has(row.id),
  version: row.version,
});

const invalid = (code: string, message: string) => new BadRequestException({ code, message });

/** Dokumen dan nilai yang menunjuk langsung ke satu pekerjaan. */
const usesOf = ({
  _count: count,
  contractAmount,
}: Pick<Full['wbs'][number], '_count' | 'contractAmount'>) =>
  count.boqLines +
  count.budgetLines +
  count.requisitions +
  count.workOrders +
  count.progressClaimLines +
  count.projectEstimateLines +
  (contractAmount.isZero() ? 0 : 1);
