import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import { documentNotFound } from '../../platform/documents/documents.service.js';
import type { PageQuery } from '../../platform/http/fields.js';
import { requireStockItems } from '../inventory/goods-access.js';
import { stockItem, toStockItem } from '../inventory/stock-select.js';
import type { CreateSpecDto, SpecDetailDto, SpecDto, SpecPageDto } from './quality.dto.js';

const full = {
  id: true,
  itemId: true,
  item: stockItem,
  versionNo: true,
  notes: true,
  createdAt: true,
  creator: { select: { displayName: true } },
  parameters: { orderBy: { lineNo: 'asc' } },
} as const satisfies Prisma.QcSpecSelect;

/** Versi tidak pernah diubah, supaya hasil uji lama tetap terbaca dengan batasnya saat itu. */
@Injectable()
export class QcSpecsService {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  async list(tx: Tx, _ctx: ActorContext, query: PageQuery): Promise<SpecPageDto> {
    const { page, pageSize } = query;
    const pattern = `%${query.search ?? ''}%`;
    const rows = await tx.$queryRaw<{ id: string; total: number }[]>`
      select id, count(*) over ()::int as total from (
        select distinct on (s.item_id) s.id, i.code
          from inventory.qc_spec s join mdm.item i on i.id = s.item_id
         where i.code ilike ${pattern} or i.name ilike ${pattern}
         order by s.item_id, s.version_no desc
      ) latest order by code limit ${pageSize} offset ${(page - 1) * pageSize}`;
    const specs = await tx.qcSpec.findMany({
      where: { id: { in: rows.map(({ id }) => id) } },
      select: full,
    });
    return {
      items: rows.map(({ id }) => toSpec(specs.find((spec) => spec.id === id)!)),
      total: rows[0]?.total ?? 0,
    };
  }

  async detail(tx: Tx, _ctx: ActorContext, id: string): Promise<SpecDetailDto> {
    const spec = await tx.qcSpec.findUnique({ where: { id }, select: full });
    if (!spec) throw documentNotFound();
    return { ...toSpec(spec), current: (await this.current(tx, spec.itemId))?.id === id };
  }

  /** Spesifikasi yang berlaku untuk item ini, atau null. */
  async current(tx: Tx, itemId: string): Promise<SpecDto | null> {
    const spec = await tx.qcSpec.findFirst({
      where: { itemId },
      select: full,
      orderBy: { versionNo: 'desc' },
    });
    return spec && toSpec(spec);
  }

  /** Langsung berlaku, menggantikan versi sebelumnya. */
  async create(
    tx: Tx,
    ctx: ActorContext,
    { itemId, notes, parameters }: CreateSpecDto,
  ): Promise<{ id: string; docNo: string }> {
    await requireStockItems(tx, [{ itemId }]);
    for (const { name, minValue, maxValue } of parameters) {
      if (minValue && maxValue && new Decimal(minValue).greaterThan(maxValue)) {
        throw invalid('LIMITS_INVALID', `Batas bawah ${name} lebih besar dari batas atasnya`);
      }
    }
    const names = parameters.map(({ name }) => name.toLowerCase());
    if (new Set(names).size !== names.length) {
      throw invalid('PARAMETER_DUPLICATE', 'Ada parameter yang ditulis dua kali');
    }
    // Dua versi yang dibuat bersamaan mendapat nomor berurutan.
    await tx.$executeRaw`select pg_advisory_xact_lock(hashtextextended(${itemId}, 1))`;
    const last = await tx.qcSpec.aggregate({ where: { itemId }, _max: { versionNo: true } });
    const versionNo = (last._max.versionNo ?? 0) + 1;
    const { organizationId } = ctx;
    const { id, item } = await tx.qcSpec.create({
      data: { organizationId, itemId, versionNo, notes: notes ?? null, createdBy: ctx.userId },
      select: { id: true, item: { select: { code: true } } },
    });
    await tx.qcSpecParameter.createMany({
      data: parameters.map(({ name, unit, minValue, maxValue }, index) => ({
        organizationId,
        specId: id,
        lineNo: index + 1,
        name,
        unit: unit ?? null,
        minValue: minValue ?? null,
        maxValue: maxValue ?? null,
      })),
    });
    await this.audit.record(tx, ctx, {
      action: 'qc_spec.created',
      actorUserId: ctx.userId,
      entityType: 'qc_spec',
      entityId: id,
      details: { item: item.code, versionNo },
    });
    return { id, docNo: `${item.code} v${versionNo}` };
  }
}

const toSpec = (row: Prisma.QcSpecGetPayload<{ select: typeof full }>): SpecDto => ({
  id: row.id,
  item: toStockItem(row.item),
  versionNo: row.versionNo,
  notes: row.notes,
  createdBy: row.creator.displayName,
  createdAt: row.createdAt,
  parameters: row.parameters.map(({ id, name, unit, minValue, maxValue }) => ({
    id,
    name,
    unit,
    minValue: minValue?.toFixed() ?? null,
    maxValue: maxValue?.toFixed() ?? null,
  })),
});

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
