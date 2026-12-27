import { Inject, Injectable } from '@nestjs/common';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import { today } from '../../platform/documents/documents.service.js';
import { ItemCosts } from '../inventory/item-costs.service.js';
import type { MaterialGroup } from '../master-data/reference.dto.js';
import type { CostType } from './cost-types.js';
import { WorkRates } from './work-rates.service.js';

type Amount = InstanceType<typeof Decimal>;

const ZERO = new Decimal(0);

/** Biaya estimasi Job. Barang jadi masuk stok dengan biaya ini sampai Job ditutup (K-14). */
@Injectable()
export class JobCosting {
  constructor(
    @Inject(ItemCosts) private readonly costs: ItemCosts,
    @Inject(WorkRates) private readonly rates: WorkRates,
  ) {}

  /**
   * Biaya estimasi per satuan hasil. Dibekukan saat pertama dipakai, supaya semua hasil Job ini
   * masuk dengan nilai yang sama. Job-nya harus sudah terkunci.
   */
  async unitCost(tx: Tx, ctx: ActorContext, jobId: string): Promise<Amount> {
    const { qty } = await tx.job.findUniqueOrThrow({ where: { id: jobId } });
    const where = { jobId };
    if ((await tx.jobCostEstimate.count({ where })) === 0) {
      const estimate = await this.estimate(tx, jobId);
      await tx.jobCostEstimate.createMany({
        data: [...estimate].map(([costType, amount]) => ({
          organizationId: ctx.organizationId,
          jobId,
          costType,
          amount: amount.toDecimalPlaces(2),
        })),
      });
    }
    const { _sum } = await tx.jobCostEstimate.aggregate({ where, _sum: { amount: true } });
    return (_sum.amount ?? ZERO).dividedBy(qty).toDecimalPlaces(6);
  }

  /** Estimasi per jenis biaya: yang sudah dibekukan, atau hitungan hari ini bila belum. */
  async estimateOf(tx: Tx, jobId: string): Promise<Map<CostType, Amount>> {
    const frozen = await tx.jobCostEstimate.findMany({ where: { jobId } });
    if (frozen.length === 0) return this.estimate(tx, jobId);
    return new Map(frozen.map(({ costType, amount }) => [costType as CostType, amount]));
  }

  /**
   * Harga rata-rata dan tarif hari ini kali kebutuhan Job. Material yang belum pernah dibeli dan
   * mesin yang belum bertarif dihitung nol (K-10); selisihnya masuk saat Job ditutup.
   */
  private async estimate(tx: Tx, jobId: string): Promise<Map<CostType, Amount>> {
    const job = await tx.job.findUniqueOrThrow({
      where: { id: jobId },
      include: {
        operations: true,
        materials: {
          include: { item: { select: { itemCategory: { select: { materialGroup: true } } } } },
        },
      },
    });
    const itemIds = job.materials.map(({ itemId }) => itemId);
    const average = await this.costs.average(tx, job.businessUnitId, itemIds);
    const lent = await customerMaterial(tx, jobId);
    const totals = new Map<CostType, Amount>();
    const add = (type: CostType, amount: Amount) =>
      totals.set(type, amount.plus(totals.get(type) ?? 0));

    for (const { itemId, item, qtyRequired, madeByJobId } of job.materials) {
      const cost =
        average.get(itemId) ?? (madeByJobId ? await this.plannedUnitCost(tx, madeByJobId) : ZERO);
      const own = Decimal.max(qtyRequired.minus(lent.get(itemId) ?? 0), 0);
      add(item.itemCategory.materialGroup as MaterialGroup, own.times(cost));
    }
    const centers = job.operations.flatMap(({ workCenterId }) => workCenterId ?? []);
    const rates = await this.rates.current(tx, [...new Set(centers)], await today(tx));
    for (const { workCenterId, machineHours, labourHours, subconPrice } of job.operations) {
      if (!workCenterId) {
        add('SUBCON', job.qty.times(subconPrice ?? 0));
        continue;
      }
      const rate = rates.get(workCenterId);
      if (!rate) continue;
      add('MACHINE', machineHours.times(rate.machineRate));
      add('LABOUR', labourHours.times(rate.labourRate));
      add('OVERHEAD', machineHours.times(rate.overheadRate));
    }
    return totals;
  }

  /** Untuk barang setengah jadi yang Job-nya belum menghasilkan apa pun. */
  private async plannedUnitCost(tx: Tx, jobId: string): Promise<Amount> {
    const { qty } = await tx.job.findUniqueOrThrow({ where: { id: jobId } });
    const amounts = [...(await this.estimate(tx, jobId)).values()];
    return amounts.reduce((sum, amount) => sum.plus(amount), ZERO).dividedBy(qty);
  }
}

/** Material titipan customer yang dipesan atau dipakai Job ini tidak menambah biaya. */
async function customerMaterial(tx: Tx, jobId: string): Promise<Map<string, Amount>> {
  const rows = await tx.$queryRaw<{ itemId: string; qty: Amount }[]>`
    select item_id as "itemId", sum(qty) as qty from (
      select b.item_id, r.qty
        from inventory.stock_reservation r join inventory.stock_balance b on b.id = r.balance_id
       where r.source_type = 'JO' and r.source_id = ${jobId}::uuid and r.status = 'ACTIVE'
         and b.owner_customer_id is not null
      union all
      select item_id, -qty from inventory.stock_ledger
       where job_id = ${jobId}::uuid and owner_customer_id is not null
         and (txn_type = 'ISSUE' or reversed_ledger_id is not null)
    ) used group by item_id`;
  return new Map(rows.map(({ itemId, qty }) => [itemId, qty]));
}
