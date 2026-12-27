import { Injectable } from '@nestjs/common';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';

/** Harga material untuk perencanaan. Nilai transaksi tetap dihitung StockPostingService. */
@Injectable()
export class ItemCosts {
  /**
   * Harga rata-rata per satuan di satu BU. Bila stoknya sedang kosong, dipakai harga satuan
   * barang yang terakhir masuk. Item yang belum pernah masuk tidak ada di hasilnya.
   */
  async average(
    tx: Tx,
    businessUnitId: string,
    itemIds: string[],
  ): Promise<Map<string, InstanceType<typeof Decimal>>> {
    const rows = await tx.$queryRaw<{ itemId: string; cost: InstanceType<typeof Decimal> }[]>`
      select i.id as "itemId",
             round(case when v.qty > 0 then v.total_value / v.qty else last.value / last.qty end, 8)
               as cost
        from unnest(${itemIds}::uuid[]) as i(id)
        left join inventory.item_valuation v
          on v.item_id = i.id and v.business_unit_id = ${businessUnitId}::uuid
        left join lateral (
          select l.value, l.qty from inventory.stock_ledger l
           where l.item_id = i.id and l.business_unit_id = ${businessUnitId}::uuid
             and l.valued and l.qty > 0 and l.txn_type <> 'REVERSAL'
           order by l.id desc limit 1
        ) last on true
       where v.qty > 0 or last.qty is not null`;
    return new Map(rows.map((row) => [row.itemId, new Decimal(row.cost)]));
  }
}
