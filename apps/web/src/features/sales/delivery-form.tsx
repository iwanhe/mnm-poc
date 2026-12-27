'use client';

import { DocumentForm } from '@/components/document-form';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal } from '@/lib/format';
import type { Deliverable, SalesOrder } from './types';

/** Yang terkecil antara sisa pesanan dan stoknya. */
const suggested = ({ qtyLeft, qtyAvailable }: Deliverable) =>
  qtyAvailable !== null && Number(qtyAvailable) < Number(qtyLeft) ? qtyAvailable : qtyLeft;

export function DeliveryForm({ order, stock }: { order: SalesOrder; stock: Deliverable[] }) {
  return (
    <DocumentForm
      fields={[
        {
          type: 'fixed',
          name: 'customer',
          label: 'Customer',
          value: order.customer.name,
          wide: true,
        },
        { type: 'text', name: 'vehicle', label: 'Kendaraan', value: '', maxLength: 100 },
        { type: 'text', name: 'notes', label: 'Catatan', value: '', maxLength: 500 },
      ]}
      lines={stock}
      fixedLines="removable"
      lineFields={(line) => [
        {
          type: 'fixed',
          name: 'description',
          label: 'Barang atau jasa',
          value: line?.description ?? '',
          ...(line && { helperText: `Sisa pesanan ${formatDecimal(line.qtyLeft)} ${line.uom}` }),
        },
        {
          type: 'fixed',
          name: 'place',
          label: 'Lot dan tempat',
          value: line?.place ? [line.lotNo, line.place].filter(Boolean).join(', ') : 'Tanpa stok',
          ...(line?.qtyAvailable && {
            helperText: `Tersedia ${formatDecimal(line.qtyAvailable)} ${line.uom}`,
          }),
        },
        {
          type: 'text',
          name: 'qty',
          label: `Qty (${line?.uom ?? ''})`,
          value: line ? formatDecimal(suggested(line)) : '',
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
        },
        { type: 'hidden', name: 'orderLineId', label: '', value: line?.orderLineId ?? '' },
        { type: 'hidden', name: 'balanceId', label: '', value: line?.balanceId ?? '' },
      ]}
      save={async ({ optional, idempotencyKey }, lines) =>
        outcomeOf(
          browserApi.POST('/api/v1/deliveries', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: {
              orderId: order.id,
              vehicle: optional('vehicle'),
              notes: optional('notes'),
              lines: lines.map((line) => ({
                orderLineId: line.text('orderLineId'),
                balanceId: line.optional('balanceId'),
                qty: line.decimal('qty'),
              })),
            },
          }),
        )
      }
      nextPath={(data) => `/penjualan/pengiriman/${(data as Created).id}`}
      cancelPath={`/penjualan/so/${order.id}`}
    />
  );
}
