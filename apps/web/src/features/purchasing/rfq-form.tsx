'use client';

import { DocumentForm } from '@/components/document-form';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal } from '@/lib/format';
import { sourceFields } from './source-line';
import type { OpenLine } from './types';

export function RfqForm({ lines }: { lines: OpenLine[] }) {
  return (
    <DocumentForm
      fields={[
        {
          type: 'date',
          name: 'dueDate',
          label: 'Batas penawaran',
          value: '',
          required: true,
        },
        { type: 'text', name: 'notes', label: 'Catatan', value: '', maxLength: 500, wide: true },
      ]}
      fixedLines="removable"
      lines={lines}
      lineFields={(line) =>
        line
          ? [
              ...sourceFields(line.id, [line.prNo, `${line.item.code} ${line.item.name}`]),
              {
                type: 'text',
                name: 'qty',
                label: `Qty (${line.item.uom})`,
                value: formatDecimal(line.qtyOpen),
                maxLength: 20,
                required: true,
                inputMode: 'decimal',
              },
            ]
          : []
      }
      save={async ({ text, optional, idempotencyKey }, values) =>
        outcomeOf(
          browserApi.POST('/api/v1/rfqs', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: {
              dueDate: text('dueDate'),
              notes: optional('notes'),
              lines: values.map((value) => ({
                requisitionLineId: value.text('requisitionLineId'),
                qty: value.decimal('qty'),
              })),
            },
          }),
        )
      }
      nextPath={(data) => `/pembelian/rfq/${(data as Created).id}`}
      cancelPath="/pembelian/kebutuhan"
    />
  );
}
