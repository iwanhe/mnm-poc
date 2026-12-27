import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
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
import { LotQuality } from '../inventory/lot-quality.service.js';
import { StockPostingService } from '../inventory/stock-posting.service.js';
import { readableLocation, stockItem, toStockItem } from '../inventory/stock-select.js';
import type { LotQualityStatus } from '../inventory/stock.types.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { DepartmentAccess } from '../master-data/department-access.service.js';
import { QcSpecsService } from './qc-specs.service.js';
import type {
  CreateInspectionDto,
  Decision,
  InspectionDto,
  InspectionPageDto,
  InspectionResultInput,
  ListInspectionsQuery,
  LotInspectionsDto,
  LotQcCommand,
  SpecDto,
} from './quality.dto.js';

const inspection = {
  id: true,
  inspectionNo: true,
  spec: { select: { versionNo: true } },
  passed: true,
  decision: true,
  decisionNote: true,
  notes: true,
  createdAt: true,
  version: true,
  inspector: { select: { displayName: true } },
  decider: { select: { displayName: true } },
  sample: { select: { qty: true } },
  results: { include: { parameter: true }, orderBy: { lineNo: 'asc' } },
} as const satisfies Prisma.InspectionSelect;

/** Lolos dengan catatan tetap lolos; catatannya terbaca di riwayat lot. */
const STATUS_AFTER: Record<Decision, LotQualityStatus> = {
  PASS: 'PASS',
  PASS_WITH_NOTE: 'PASS',
  HOLD: 'HOLD',
  REWORK: 'REWORK',
  REJECT: 'REJECT',
};

/**
 * Lot karantina yang semua parameternya memenuhi batas langsung lolos. Selain itu, termasuk uji
 * ulang lot yang pernah gagal, lotnya ditahan sampai Supervisor QC memutuskan (K-11).
 */
@Injectable()
export class InspectionsService {
  constructor(
    @Inject(DepartmentAccess) private readonly departments: DepartmentAccess,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(LotQuality) private readonly lots: LotQuality,
    @Inject(QcSpecsService) private readonly specs: QcSpecsService,
    @Inject(StockPostingService) private readonly stock: StockPostingService,
  ) {}

  async list(tx: Tx, ctx: ActorContext, query: ListInspectionsQuery): Promise<InspectionPageDto> {
    const { search, status, itemId, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.InspectionWhereInput = {
      lot: {
        stockBalances: { some: { location: readableLocation(ctx) } },
        ...(itemId && { itemId }),
      },
      ...(status && { decision: status === 'WAITING' ? null : { not: null } }),
      ...(search && {
        OR: [
          { inspectionNo: contains },
          { lot: { lotNo: contains } },
          { lot: { item: { OR: [{ code: contains }, { name: contains }] } } },
        ],
      }),
    };
    const rows = await tx.inspection.findMany({
      where,
      select: {
        id: true,
        inspectionNo: true,
        passed: true,
        decision: true,
        createdAt: true,
        inspector: { select: { displayName: true } },
        lot: { select: { id: true, lotNo: true, item: stockItem } },
      },
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return {
      items: rows.map(({ lot, inspector, decision, ...row }) => ({
        ...row,
        lotId: lot.id,
        lotNo: lot.lotNo,
        item: toStockItem(lot.item),
        decision: decision as Decision | null,
        inspectedBy: inspector.displayName,
      })),
      total: await tx.inspection.count({ where }),
    };
  }

  async ofLot(tx: Tx, ctx: ActorContext, lotId: string): Promise<LotInspectionsDto> {
    const lot = await tx.itemLot.findFirst({
      where: { id: lotId, stockBalances: { some: { location: readableLocation(ctx) } } },
      select: {
        itemId: true,
        inspections: { select: { ...inspection, inspectedBy: true }, orderBy: { id: 'desc' } },
        stockBalances: {
          where: { qtyOnHand: { gt: 0 } },
          select: { location: { select: { warehouse: { select: { businessUnitId: true } } } } },
        },
      },
    });
    if (!lot) throw documentNotFound();
    const waiting = lot.inspections.some(({ decision }) => decision === null);
    const acts =
      lot.stockBalances.length > 0 &&
      lot.stockBalances.every(({ location }) =>
        ctx.buIds.includes(location.warehouse.businessUnitId),
      );
    const permissions = permissionsOf(ctx.roles);
    const decides =
      permissions.includes('lot-quality.update') &&
      !lot.inspections.some(({ inspectedBy }) => inspectedBy === ctx.userId);
    const commands: LotQcCommand[] = [
      ...(permissions.includes('inspection.create') && !waiting ? (['inspect'] as const) : []),
      ...(decides ? [waiting ? ('decide' as const) : ('change' as const)] : []),
    ];
    return {
      spec: await this.specs.current(tx, lot.itemId),
      produced: await isProduced(tx, lotId),
      inspections: lot.inspections.map(toInspection),
      commands: acts ? commands : [],
    };
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    lotId: string,
    { version, notes, results, sample }: CreateInspectionDto,
  ): Promise<CreatedDocumentDto> {
    const lot = await this.lots.lock(tx, ctx, lotId, version);
    const [businessUnitId] = lot.businessUnitIds;
    if (!businessUnitId) throw wrongStatus('Lot ini sudah habis, jadi tidak bisa diuji');
    const earlier = await tx.inspection.findMany({
      where: { lotId },
      select: { decision: true, passed: true },
    });
    if (earlier.some(({ decision }) => decision === null)) {
      throw wrongStatus('Hasil uji sebelumnya masih menunggu keputusan Supervisor QC');
    }
    const spec = await this.specs.current(tx, lot.itemId);
    const lines = judge(spec, results);
    const passed = lines.every(({ ok }) => ok);

    const inspectionNo = await this.documents.nextNumber(tx, ctx, 'QC', businessUnitId);
    const { organizationId } = ctx;
    const automatic =
      passed && lot.qualityStatus === 'QUARANTINE' && earlier.every((row) => row.passed);
    const { id } = await tx.inspection.create({
      data: {
        organizationId,
        inspectionNo,
        lotId,
        specId: spec?.id ?? null,
        passed,
        notes: notes ?? null,
        inspectedBy: ctx.userId,
        ...(automatic && { decision: 'PASS', decidedAt: new Date() }),
      },
      select: { id: true },
    });
    await tx.inspectionResult.createMany({
      data: lines.map((line, index) => ({
        ...line,
        organizationId,
        inspectionId: id,
        lineNo: index + 1,
      })),
    });
    if (sample) {
      const sampleLedgerId = await this.takeSample(tx, ctx, lotId, { id, inspectionNo }, sample);
      await tx.inspection.update({ where: { id }, data: { sampleLedgerId } });
    }
    await this.lots.change(tx, ctx, lot, automatic ? 'PASS' : 'HOLD', inspectionNo);
    await this.documents.record(tx, ctx, 'inspection', 'created', id, { inspectionNo, passed });
    return { id, docNo: inspectionNo };
  }

  async decide(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    decision: Decision,
    note: string | null,
  ): Promise<void> {
    const found = await tx.inspection.findUnique({ where: { id }, select: { lotId: true } });
    if (!found) throw documentNotFound();
    const lot = await this.lots.lock(tx, ctx, found.lotId);
    await this.documents.lock(tx, 'inspection', id, version);
    const row = await tx.inspection.findUniqueOrThrow({ where: { id } });
    if (row.decision !== null) throw wrongStatus('Hasil uji ini sudah diputuskan');
    await this.lots.assertNotInspector(tx, ctx, found.lotId);
    if (!note && (decision === 'PASS_WITH_NOTE' || (decision === 'PASS' && !row.passed))) {
      throw invalid('NOTE_REQUIRED', 'Isi catatan kenapa lot ini boleh dipakai');
    }
    await tx.inspection.update({
      where: { id },
      data: {
        decision,
        decisionNote: note,
        decidedBy: ctx.userId,
        decidedAt: new Date(),
        version: { increment: 1 },
      },
    });
    await this.lots.change(
      tx,
      ctx,
      lot,
      STATUS_AFTER[decision],
      note ? `${row.inspectionNo}: ${note}` : row.inspectionNo,
    );
    await this.documents.record(tx, ctx, 'inspection', 'decided', id, { decision });
  }

  /** Sampel penerimaan habis dipakai uji dan dibebankan ke departemen QC (REQ-18.14). */
  private async takeSample(
    tx: Tx,
    ctx: ActorContext,
    lotId: string,
    source: { id: string; inspectionNo: string },
    { balanceId, qty, departmentId }: NonNullable<CreateInspectionDto['sample']>,
  ): Promise<string> {
    if (await isProduced(tx, lotId)) {
      throw invalid('SAMPLE_NOT_ALLOWED', 'Sampel hasil produksi tidak mengurangi stok');
    }
    await this.departments.requireMember(tx, ctx, departmentId);
    const balance = await tx.stockBalance.findFirst({ where: { id: balanceId, lotId } });
    if (!balance) throw invalid('BALANCE_UNKNOWN', 'Pilih stok dari lot ini');
    if (balance.ownerCustomerId) {
      throw new ConflictException({
        code: 'CUSTOMER_STOCK',
        message: 'Sampel dari material customer tidak bisa dibebankan ke kita',
      });
    }
    const { itemId, locationId, binId } = balance;
    const [posted] = await this.stock.post(tx, ctx, {
      txnDate: await today(tx),
      source: { type: 'QC', id: source.id, no: source.inspectionNo },
      moves: [
        {
          txnType: 'ISSUE',
          itemId,
          locationId,
          binId,
          lotId,
          qty,
          departmentId,
          alsoStatuses: ['QUARANTINE', 'HOLD', 'REWORK', 'REJECT'],
        },
      ],
    });
    return posted!.id;
  }
}

/** Termasuk bagian lot yang ditolak customer dan menjadi lot sendiri. */
async function isProduced(tx: Tx, lotId: string): Promise<boolean> {
  const { sourceLotId } = await tx.itemLot.findUniqueOrThrow({ where: { id: lotId } });
  const where = { lotId: sourceLotId ?? lotId, txnType: 'PROD_RECEIPT' };
  return (await tx.stockLedger.count({ where })) > 0;
}

/** Yang punya batas dinilai dari angkanya, bukan dari penilaian penguji. */
function judge(spec: SpecDto | null, results: InspectionResultInput[]) {
  if (!spec) {
    const [only, extra] = results;
    if (!only || extra || only.parameterId || typeof only.ok !== 'boolean') {
      throw invalid('RESULTS_INVALID', 'Item ini belum punya spesifikasi: isi satu penilaian umum');
    }
    return [{ parameterId: null, value: only.value ?? null, ok: only.ok, note: only.note ?? null }];
  }
  if (results.length !== spec.parameters.length) {
    throw invalid('RESULTS_INVALID', 'Semua parameter di spesifikasi harus diisi sekali');
  }
  return spec.parameters.map(({ id, name, minValue, maxValue }) => {
    const result = results.find(({ parameterId }) => parameterId === id);
    if (!result) {
      throw invalid('RESULTS_INVALID', `Hasil ${name} belum diisi, atau spesifikasinya berubah`);
    }
    const common = { parameterId: id, note: result.note ?? null };
    if (minValue === null && maxValue === null) {
      if (typeof result.ok !== 'boolean') {
        throw invalid('RESULTS_INVALID', `Nilai ${name} sesuai atau tidak`);
      }
      return { ...common, value: result.value ?? null, ok: result.ok };
    }
    if (!result.value) throw invalid('RESULTS_INVALID', `Isi hasil ukur ${name}`);
    const value = new Decimal(result.value);
    const ok =
      (minValue === null || value.greaterThanOrEqualTo(minValue)) &&
      (maxValue === null || value.lessThanOrEqualTo(maxValue));
    return { ...common, value: result.value, ok };
  });
}

const toInspection = (
  row: Prisma.InspectionGetPayload<{ select: typeof inspection }>,
): InspectionDto => ({
  id: row.id,
  inspectionNo: row.inspectionNo,
  specVersion: row.spec?.versionNo ?? null,
  passed: row.passed,
  decision: row.decision as Decision | null,
  decisionNote: row.decisionNote,
  decidedBy: row.decider?.displayName ?? null,
  sampleQty: row.sample?.qty.abs().toFixed() ?? null,
  notes: row.notes,
  inspectedBy: row.inspector.displayName,
  createdAt: row.createdAt,
  version: row.version,
  results: row.results.map(({ parameter, value, ok, note }) => ({
    name: parameter?.name ?? 'Penilaian umum',
    unit: parameter?.unit ?? null,
    minValue: parameter?.minValue?.toFixed() ?? null,
    maxValue: parameter?.maxValue?.toFixed() ?? null,
    value: value?.toFixed() ?? null,
    ok,
    note,
  })),
});

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
