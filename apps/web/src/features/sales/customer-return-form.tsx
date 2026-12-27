'use client';

import { DocumentForm } from '@/components/document-form';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal, today } from '@/lib/format';
import type { Delivery } from './types';

type Line = Delivery['lines'][number];

/** Yang tidak diretur dihapus barisnya. */
export function CustomerReturnForm({ delivery }: { delivery: Delivery }) {
  const leftOf = (line: Line) => Number(line.qtyAccepted) - Number(line.qtyReturned);
  return (
    <DocumentForm<Line>
      fields={[
        {
          type: 'date',
          name: 'receivedDate',
          label: 'Tanggal barang diterima',
          value: today(),
          required: true,
          min: delivery.receivedDate!,
          max: today(),
        },
        {
          type: 'text',
          name: 'reference',
          label: 'Surat jalan retur dari customer',
          value: '',
          maxLength: 100,
        },
        {
          type: 'text',
          name: 'reason',
          label: 'Alasan retur',
          value: '',
          maxLength: 500,
          required: true,
          wide: true,
        },
      ]}
      lines={delivery.lines.filter((line) => line.itemCode && leftOf(line) > 0)}
      fixedLines="removable"
      lineFields={(line) => [
        { type: 'hidden', name: 'deliveryLineId', label: '', value: line?.id ?? '' },
        {
          type: 'fixed',
          name: 'description',
          label: 'Barang',
          value: line?.description ?? '',
          ...(line?.lotNo && { helperText: `Lot ${line.lotNo}` }),
          wide: true,
        },
        {
          type: 'text',
          name: 'qty',
          label: `Diretur (${line?.uom})`,
          value: '',
          maxLength: 24,
          required: true,
          inputMode: 'decimal',
          helperText: `Paling banyak ${formatDecimal(String(line ? leftOf(line) : 0))}`,
        },
      ]}
      save={(values, lines) =>
        outcomeOf(
          browserApi.POST('/api/v1/customer-returns', {
            params: { header: { 'Idempotency-Key': values.idempotencyKey } },
            body: {
              deliveryId: delivery.id,
              receivedDate: values.text('receivedDate'),
              reference: values.optional('reference'),
              reason: values.text('reason'),
              lines: lines.map((line) => ({
                deliveryLineId: line.text('deliveryLineId'),
                qty: line.decimal('qty'),
              })),
            },
          }),
        )
      }
      nextPath={(data) => `/penjualan/retur/${(data as Created).id}`}
      cancelPath={`/penjualan/pengiriman/${delivery.id}`}
    />
  );
}
