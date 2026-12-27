import { ConflictException } from '@nestjs/common';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';

type Amount = InstanceType<typeof Decimal>;

/** Satu baris penerimaan barang atau jasa, dengan yang sudah dan sedang difaktur. */
export interface ReceiptBilling {
  id: string;
  kind: 'GOODS' | 'SERVICE';
  orderId: string;
  poNo: string;
  receiptNo: string;
  receiptDate: Date;
  reference: string;
  vendorId: string;
  businessUnitId: string;
  itemId: string;
  lotId: string | null;
  accountId: string | null;
  unitPrice: Amount;
  qty: Amount;
  amount: Amount;
  billedQty: Amount;
  billedAmount: Amount;
  pendingQty: Amount;
}

export const receiptBilling = (tx: Tx, ids: string[]): Promise<ReceiptBilling[]> =>
  ids.length === 0
    ? Promise.resolve([])
    : tx.$queryRaw<ReceiptBilling[]>`
        select id, kind, order_id as "orderId", po_no as "poNo", receipt_no as "receiptNo",
               receipt_date as "receiptDate", reference, vendor_id as "vendorId",
               business_unit_id as "businessUnitId", item_id as "itemId", lot_id as "lotId",
               account_id as "accountId", unit_price as "unitPrice", qty, amount,
               billed_qty as "billedQty", billed_amount as "billedAmount", pending_qty as "pendingQty"
          from procurement.receipt_billing where id = any(${ids}::uuid[])`;

/** Yang sudah difaktur tidak bisa dibatalkan atau diretur sebelum fakturnya dibatalkan. */
export async function assertNotBilled(tx: Tx, id: string, qty: Amount | string): Promise<void> {
  const [row] = await receiptBilling(tx, [id]);
  const billed = row ? row.billedQty.plus(row.pendingQty) : new Decimal(0);
  if (row && !billed.isZero() && row.qty.minus(billed).lessThan(qty)) {
    throw new ConflictException({
      code: 'ALREADY_BILLED',
      message: 'Yang sudah difaktur vendor tidak bisa dikembalikan. Batalkan dulu fakturnya.',
    });
  }
}
