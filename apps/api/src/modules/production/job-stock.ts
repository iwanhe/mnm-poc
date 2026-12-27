import type { Prisma } from '../../generated/prisma/client.js';
import type { Tx } from '../../platform/db/db.service.js';
import { reference, stockItem } from '../inventory/stock-select.js';
import type { LocationType } from '../master-data/organization.dto.js';

/** Sumber reservasi stok untuk Job. */
export const jobSource = (id: string) => ({ type: 'JO', id });

/** Material dan hasil hanya dicatat di Job yang sudah disetujui dan belum selesai (REQ-18.1). */
export const RUNNING: readonly string[] = ['APPROVED', 'IN_PROGRESS'];

/** Lokasi yang isinya bukan bahan siap pakai. */
export const NOT_FOR_USE: string[] = [
  'IN_TRANSIT',
  'DEPT_LOAN',
  'SUBCON',
  'HOLD',
  'RETUR',
  'WASTE',
  'AVAL',
  'SPAREPART_2ND',
  'FG_INSPECTION',
] satisfies LocationType[];

export const heldBalance = {
  id: true,
  itemId: true,
  item: stockItem,
  locationId: true,
  location: { select: { ...reference.select, type: true } },
  binId: true,
  bin: { select: { code: true } },
  lotId: true,
  lot: { select: { lotNo: true } },
  ownerCustomerId: true,
  ownerCustomer: { select: { name: true } },
} as const satisfies Prisma.StockBalanceSelect;

/** Sudah keluar dari gudang: di staging Job, atau di vendor yang mengerjakannya. */
export const outsideStorage = (locationId: string): Prisma.StockBalanceWhereInput => ({
  OR: [{ locationId }, { location: { type: 'SUBCON' } }],
});

export type HeldBalance = Prisma.StockBalanceGetPayload<{ select: typeof heldBalance }>;

/** Customer yang memesan Job ini, langsung atau lewat Job induknya. Null untuk kebutuhan sendiri. */
export async function customerOf(tx: Tx, jobId: string): Promise<string | null> {
  const [row] = await tx.$queryRaw<{ customerId: string }[]>`
    with recursive line as (
      select id, parent_job_id, sales_order_line_id from production.job where id = ${jobId}::uuid
      union all
      select j.id, j.parent_job_id, j.sales_order_line_id
        from production.job j join line on j.id = line.parent_job_id
    )
    select o.customer_id as "customerId"
      from line join sales.sales_order_line l on l.id = line.sales_order_line_id
      join sales.sales_order o on o.id = l.order_id limit 1`;
  return row?.customerId ?? null;
}
