'use client';

import { DocumentForm } from '@/components/document-form';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal, formatRupiah } from '@/lib/format';
import type { EstimateMaterial } from './types';

interface Props {
  inquiryId: string;
  inquiryLineId: string;
  materials: EstimateMaterial[];
}

export function EstimateForm({ inquiryId, inquiryLineId, materials }: Props) {
  return (
    <DocumentForm
      fields={[
        { type: 'text', name: 'notes', label: 'Catatan', value: '', maxLength: 500, wide: true },
      ]}
      fixedLines
      lines={materials}
      lineFields={(line) =>
        line
          ? [
              {
                type: 'fixed',
                name: 'item',
                label: 'Material',
                value: `${line.item.code} ${line.item.name}`,
                wide: true,
              },
              {
                type: 'fixed',
                name: 'qty',
                label: 'Kebutuhan',
                value: `${formatDecimal(line.qty)} ${line.item.uom}`,
              },
              line.averageCost
                ? {
                    type: 'fixed',
                    name: 'average',
                    label: 'Harga rata-rata stok',
                    value: formatRupiah(line.averageCost),
                  }
                : {
                    type: 'text',
                    name: 'unitPrice',
                    label: `Perkiraan harga per ${line.item.uom}`,
                    value: '',
                    maxLength: 20,
                    required: true,
                    inputMode: 'decimal',
                    helperText: 'Item ini belum pernah masuk stok',
                  },
              {
                type: 'hidden',
                name: 'itemId',
                label: '',
                value: line.averageCost ? '' : line.item.id,
              },
            ]
          : []
      }
      save={({ optional, idempotencyKey }, lines) =>
        outcomeOf(
          browserApi.POST('/api/v1/estimates', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: {
              inquiryLineId,
              notes: optional('notes'),
              prices: lines
                .filter((line) => line.text('itemId'))
                .map((line) => ({
                  itemId: line.text('itemId'),
                  unitPrice: line.decimal('unitPrice'),
                })),
            },
          }),
        )
      }
      nextPath={(data) => `/penjualan/estimasi/${(data as Created).id}`}
      cancelPath={`/penjualan/inquiry/${inquiryId}`}
    />
  );
}
