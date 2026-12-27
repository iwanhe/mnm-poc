import { ConflictException, BadRequestException, Inject, Injectable } from '@nestjs/common';
import { readableBusinessUnits } from '../../platform/auth/bu-access.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import {
  documentNotFound,
  DocumentsService,
  today,
} from '../../platform/documents/documents.service.js';
import { lineAmount, totalOf } from '../../platform/money/amounts.js';
import { ItemCosts } from '../inventory/item-costs.service.js';
import { reference, stockItem, toStockItem } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import {
  type Batch,
  type BatchMaterial,
  RecipeExplosion,
} from '../production/recipe-explosion.service.js';
import { WorkRates } from '../production/work-rates.service.js';
import {
  COST_TYPES,
  type CostType,
  type CreateEstimateDto,
  type EstimateDetailDto,
  type EstimateMaterialDto,
} from './estimates.dto.js';
import { InquiriesService } from './inquiries.service.js';

type Amount = InstanceType<typeof Decimal>;

interface CostLine {
  costType: CostType;
  madeItemId: string;
  itemId?: string;
  workCenterId?: string;
  description: string;
  qty: Amount;
  unitCost: Amount;
  manualPrice?: boolean;
}

/** Biaya dari recipe yang berlaku, harga rata-rata, dan tarif hari ini (REQ-17.7). */
@Injectable()
export class EstimatesService {
  constructor(
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(InquiriesService) private readonly inquiries: InquiriesService,
    @Inject(RecipeExplosion) private readonly recipes: RecipeExplosion,
    @Inject(ItemCosts) private readonly costs: ItemCosts,
    @Inject(WorkRates) private readonly rates: WorkRates,
  ) {}

  /** Material yang dibutuhkan beserta harganya, supaya yang belum punya harga bisa diisi dulu. */
  async materials(
    tx: Tx,
    ctx: ActorContext,
    inquiryLineId: string,
  ): Promise<EstimateMaterialDto[]> {
    const line = await this.lineOf(tx, ctx, inquiryLineId);
    const batches = await this.recipes.explode(tx, line);
    const needs = new Map<string, Amount>();
    for (const { itemId, qty } of stockMaterials(batches)) {
      needs.set(itemId, qty.plus(needs.get(itemId) ?? 0));
    }
    const ids = [...needs.keys()];
    const average = await this.costs.average(tx, line.businessUnitId, ids);
    const items = await tx.item.findMany({ where: { id: { in: ids } }, ...stockItem });
    return items
      .sort((a, b) => (a.code < b.code ? -1 : 1))
      .map((item) => ({
        item: toStockItem(item),
        qty: needs.get(item.id)!.toFixed(),
        averageCost: average.get(item.id)?.toFixed() ?? null,
      }));
  }

  async create(
    tx: Tx,
    ctx: ActorContext,
    { inquiryLineId, notes, prices }: CreateEstimateDto,
  ): Promise<CreatedDocumentDto> {
    const line = await this.lineOf(tx, ctx, inquiryLineId);
    // Qty inquiry tidak bisa berubah lagi setelah punya estimasi.
    await this.inquiries.lockOpen(tx, ctx, line.inquiryId);
    const batches = await this.recipes.explode(tx, line);
    const lines = await this.costLines(tx, line.businessUnitId, batches, prices);
    const amounts = lines.map(({ qty, unitCost }) => lineAmount(qty, unitCost));
    const { organizationId } = ctx;
    const estimateNo = await this.documents.nextNumber(tx, ctx, 'ES', line.businessUnitId);
    const { id } = await tx.estimate.create({
      data: {
        organizationId,
        estimateNo,
        inquiryLineId,
        businessUnitId: line.businessUnitId,
        itemId: line.itemId,
        recipeVersionId: batches[0].recipeVersionId,
        qty: line.qty,
        totalCost: totalOf(amounts),
        notes: notes ?? null,
        createdBy: ctx.userId,
      },
      select: { id: true },
    });
    await tx.estimateLine.createMany({
      data: lines.map((cost, index) => ({
        ...cost,
        organizationId,
        estimateId: id,
        lineNo: index + 1,
        amount: amounts[index]!,
      })),
    });
    await this.documents.record(tx, ctx, 'estimate', 'created', id, { estimateNo });
    return { id, docNo: estimateNo };
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<EstimateDetailDto> {
    const row = await tx.estimate.findFirst({
      where: { id, businessUnitId: readableBusinessUnits(ctx) },
      include: {
        item: stockItem,
        creator: { select: { displayName: true } },
        recipeVersion: { select: { versionNo: true, recipe: { select: { recipeNo: true } } } },
        inquiryLine: {
          select: { inquiry: { select: { id: true, inquiryNo: true, customer: reference } } },
        },
        lines: {
          orderBy: { lineNo: 'asc' },
          include: {
            madeItem: { select: { code: true, uom: { select: { code: true } } } },
            item: { select: { uom: { select: { code: true } } } },
          },
        },
      },
    });
    if (!row) throw documentNotFound();
    const { inquiry } = row.inquiryLine;
    return {
      id: row.id,
      estimateNo: row.estimateNo,
      inquiry: { id: inquiry.id, docNo: inquiry.inquiryNo },
      customer: inquiry.customer,
      item: toStockItem(row.item),
      recipe: {
        id: row.recipeVersionId,
        docNo: `${row.recipeVersion.recipe.recipeNo} v${row.recipeVersion.versionNo}`,
      },
      qty: row.qty.toFixed(),
      totalCost: row.totalCost.toFixed(),
      unitCost: row.totalCost.dividedBy(row.qty).toDecimalPlaces(2).toFixed(),
      notes: row.notes,
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      totals: COST_TYPES.map((costType) => ({
        costType,
        amount: totalOf(
          row.lines.filter((line) => line.costType === costType).map((line) => line.amount),
        ).toFixed(),
      })).filter(({ amount }) => amount !== '0'),
      lines: row.lines.map((line) => ({
        costType: line.costType as CostType,
        madeItem: line.madeItem.code,
        description: line.description,
        qty: line.qty.toFixed(),
        unit: line.item?.uom.code ?? (line.workCenterId ? 'jam' : line.madeItem.uom.code),
        unitCost: line.unitCost.toFixed(),
        manualPrice: line.manualPrice,
        amount: line.amount.toFixed(),
      })),
    };
  }

  private async lineOf(tx: Tx, ctx: ActorContext, id: string) {
    const line = await tx.inquiryLine.findFirst({
      where: { id, inquiry: { businessUnitId: readableBusinessUnits(ctx) } },
      select: {
        inquiryId: true,
        itemId: true,
        qty: true,
        inquiry: { select: { businessUnitId: true } },
      },
    });
    if (!line) throw documentNotFound();
    if (!line.itemId) {
      throw new BadRequestException({
        code: 'ITEM_REQUIRED',
        message: 'Baris inquiry ini belum punya kode item, jadi biayanya belum bisa dihitung',
      });
    }
    return {
      inquiryId: line.inquiryId,
      itemId: line.itemId,
      qty: line.qty,
      businessUnitId: line.inquiry.businessUnitId,
    };
  }

  private async costLines(
    tx: Tx,
    businessUnitId: string,
    batches: Batch[],
    prices: CreateEstimateDto['prices'],
  ): Promise<CostLine[]> {
    const materials = stockMaterials(batches);
    const average = await this.costs.average(tx, businessUnitId, [
      ...new Set(materials.map(({ itemId }) => itemId)),
    ]);
    const manual = new Map(prices.map(({ itemId, unitPrice }) => [itemId, new Decimal(unitPrice)]));
    const missing = materials.filter(({ itemId }) => !average.has(itemId) && !manual.has(itemId));
    if (missing.length > 0) {
      const codes = [...new Set(missing.map(({ code }) => code))].join(', ');
      throw new ConflictException({
        code: 'MATERIAL_PRICE_MISSING',
        message: `Harga ${codes} belum ada di stok. Isi perkiraan harganya.`,
      });
    }
    const centers = batches.flatMap((batch) =>
      batch.operations.flatMap((operation) => operation.workCenterId ?? []),
    );
    const rates = await this.rates.require(tx, [...new Set(centers)], await today(tx));

    return batches.flatMap((batch): CostLine[] => {
      const { itemId: madeItemId } = batch;
      return [
        ...batch.materials
          .filter((material) => material.madeBy === null)
          .map((material) => ({
            costType: material.group,
            madeItemId,
            itemId: material.itemId,
            description: `${material.code} ${material.name}`,
            qty: material.qty,
            // Harga rata-rata selalu menang, supaya estimasi tidak memakai harga karangan.
            unitCost: average.get(material.itemId) ?? manual.get(material.itemId)!,
            manualPrice: !average.has(material.itemId),
          })),
        ...batch.operations.flatMap((operation): CostLine[] => {
          const { workCenterId, name, machineHours, labourHours } = operation;
          if (!workCenterId) {
            const unitCost = operation.subconPrice!;
            return [
              { costType: 'SUBCON', madeItemId, description: name, qty: batch.qty, unitCost },
            ];
          }
          const rate = rates.get(workCenterId)!;
          const hourly = { madeItemId, workCenterId, description: name };
          return [
            { ...hourly, costType: 'MACHINE', qty: machineHours, unitCost: rate.machineRate },
            { ...hourly, costType: 'LABOUR', qty: labourHours, unitCost: rate.labourRate },
            { ...hourly, costType: 'OVERHEAD', qty: machineHours, unitCost: rate.overheadRate },
          ];
        }),
      ];
    });
  }
}

const stockMaterials = (batches: Batch[]): BatchMaterial[] =>
  batches.flatMap((batch) => batch.materials.filter(({ madeBy }) => madeBy === null));
