import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import { today } from '../../platform/documents/documents.service.js';
import { ItemCosts } from '../inventory/item-costs.service.js';
import { reference, stockItem, toStockItem } from '../inventory/stock-select.js';
import { COST_TYPES, type CostType } from './cost-types.js';
import { type Batch, RecipeExplosion } from './recipe-explosion.service.js';
import type {
  CalculateStandardCostsDto,
  ListStandardCostsQuery,
  StandardCostPageDto,
} from './standard-costs.dto.js';
import { WorkRates } from './work-rates.service.js';

type Amount = InstanceType<typeof Decimal>;

const ZERO = new Decimal(0);

/** Biaya standar tahunan. Hanya pembanding; tidak pernah dipakai di jurnal (REQ-19.9). */
@Injectable()
export class StandardCosts {
  constructor(
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ItemCosts) private readonly costs: ItemCosts,
    @Inject(RecipeExplosion) private readonly recipes: RecipeExplosion,
    @Inject(WorkRates) private readonly rates: WorkRates,
  ) {}

  async list(
    tx: Tx,
    ctx: ActorContext,
    { search, year, page, pageSize }: ListStandardCostsQuery,
  ): Promise<StandardCostPageDto> {
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.StandardCostWhereInput = {
      businessUnitId: readableBusinessUnits(ctx),
      ...(year && { year }),
      ...(search && { item: { OR: [{ code: contains }, { name: contains }] } }),
    };
    const rows = await tx.standardCost.findMany({
      where,
      include: { item: stockItem, businessUnit: reference, lines: true },
      orderBy: [{ year: 'desc' }, { item: { code: 'asc' } }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        item: toStockItem(row.item),
        businessUnit: row.businessUnit,
        year: row.year,
        batchQty: row.batchQty.toFixed(),
        unpriced: row.unpriced,
        unitCost: row.lines.reduce((sum, line) => sum.plus(line.unitCost), ZERO).toFixed(),
        lines: COST_TYPES.flatMap((costType) => {
          const line = row.lines.find((other) => other.costType === costType);
          return line ? [{ costType, unitCost: line.unitCost.toFixed() }] : [];
        }),
      })),
      total: await tx.standardCost.count({ where }),
    };
  }

  /**
   * Yang sudah lengkap tidak dihitung ulang, supaya pembandingnya tetap sepanjang tahun. Produk
   * baru, dan yang dulu belum punya semua harga, ikut dihitung bila dijalankan lagi.
   */
  async calculate(
    tx: Tx,
    ctx: ActorContext,
    { businessUnitId, year }: CalculateStandardCostsDto,
  ): Promise<void> {
    assertCanActIn(ctx, businessUnitId);
    const date = await today(tx);
    if (year < Number(date.slice(0, 4))) {
      throw new BadRequestException({
        code: 'YEAR_PASSED',
        message: 'Standar tahun yang sudah lewat tidak bisa dihitung dengan harga hari ini',
      });
    }
    const { organizationId } = ctx;
    // Dua perhitungan bersamaan berjalan bergantian.
    await tx.$executeRaw`
      select pg_advisory_xact_lock(hashtextextended(${`standard-cost/${businessUnitId}`}, 0))`;
    const versions = await tx.recipeVersion.findMany({
      where: {
        status: 'APPROVED',
        recipe: {
          businessUnitId,
          item: { standardCosts: { none: { year, unpriced: null } } },
        },
      },
      select: { id: true, outputQty: true, recipe: { select: { itemId: true } } },
      orderBy: { id: 'asc' },
    });
    if (versions.length === 0) {
      throw new ConflictException({
        code: 'NOTHING_TO_CALCULATE',
        message: `Semua produk dengan recipe di BU ini sudah punya biaya standar ${year}`,
      });
    }
    await tx.standardCostLine.deleteMany({
      where: { standardCost: { businessUnitId, year, unpriced: { not: null } } },
    });
    for (const { id: recipeVersionId, outputQty, recipe } of versions) {
      const { itemId } = recipe;
      const batches = await this.recipes.explode(tx, { itemId, businessUnitId, qty: outputQty });
      const { totals, unpriced } = await this.priceOf(tx, businessUnitId, batches, date);
      const data = {
        recipeVersionId,
        batchQty: outputQty,
        unpriced: unpriced.length > 0 ? unpriced.join(', ') : null,
        calculatedBy: ctx.userId,
      };
      const { id: standardCostId } = await tx.standardCost.upsert({
        where: { organizationId_itemId_year: { organizationId, itemId, year } },
        create: { ...data, organizationId, itemId, businessUnitId, year },
        update: { ...data, version: { increment: 1 } },
        select: { id: true },
      });
      await tx.standardCostLine.createMany({
        data: [...totals]
          .filter(([, amount]) => amount.greaterThan(0))
          .map(([costType, amount]) => ({
            organizationId,
            standardCostId,
            costType,
            unitCost: amount.dividedBy(outputQty).toDecimalPlaces(6),
          })),
      });
    }
    await this.audit.record(tx, ctx, {
      action: 'standard_cost.calculated',
      actorUserId: ctx.userId,
      entityType: 'business_unit',
      entityId: businessUnitId,
      details: { year, items: versions.length },
    });
  }

  /** Biaya batch pertama per jenis. Barang setengah jadi masuk sebagai material, dari batch-nya. */
  private async priceOf(
    tx: Tx,
    businessUnitId: string,
    batches: Batch[],
    date: string,
  ): Promise<{ totals: Map<CostType, Amount>; unpriced: string[] }> {
    const average = await this.costs.average(
      tx,
      businessUnitId,
      batches.flatMap(({ materials }) => materials.map(({ itemId }) => itemId)),
    );
    const centers = batches.flatMap(({ operations }) =>
      operations.flatMap(({ workCenterId }) => workCenterId ?? []),
    );
    const rates = await this.rates.current(tx, [...new Set(centers)], date);
    const unpriced = new Set<string>();
    const cost = (index: number): Map<CostType, Amount> => {
      const totals = new Map<CostType, Amount>();
      const add = (type: CostType, amount: Amount) =>
        totals.set(type, amount.plus(totals.get(type) ?? 0));
      const { materials, operations, qty } = batches[index]!;
      for (const { itemId, code, group, qty: need, madeBy } of materials) {
        if (madeBy !== null) {
          add(
            group,
            [...cost(madeBy).values()].reduce((sum, amount) => sum.plus(amount), ZERO),
          );
          continue;
        }
        const price = average.get(itemId);
        if (!price) unpriced.add(code);
        add(group, need.times(price ?? 0));
      }
      for (const { name, workCenterId, machineHours, labourHours, subconPrice } of operations) {
        if (!workCenterId) {
          add('SUBCON', qty.times(subconPrice ?? 0));
          continue;
        }
        const rate = rates.get(workCenterId);
        if (!rate) unpriced.add(name);
        add('MACHINE', machineHours.times(rate?.machineRate ?? 0));
        add('LABOUR', labourHours.times(rate?.labourRate ?? 0));
        add('OVERHEAD', machineHours.times(rate?.overheadRate ?? 0));
      }
      return totals;
    };
    return { totals: cost(0), unpriced: [...unpriced].sort() };
  }
}
