import type { Tx } from '../../platform/db/db.service.js';
import { stillInUse } from './master-records.service.js';

type StockKey =
  { itemId: string } | { locationId: string } | { binId: string } | { ownerCustomerId: string };

/**
 * Menolak perubahan master yang masih menyimpan stok. Panggil setelah master-nya dikunci: posting
 * stok mengunci master yang sama, jadi stok tidak bisa masuk di antaranya.
 */
export async function assertNoStock(tx: Tx, key: StockKey, message: string): Promise<void> {
  if (await tx.stockBalance.count({ where: { ...key, qtyOnHand: { gt: 0 } } })) {
    throw stillInUse(message);
  }
}
