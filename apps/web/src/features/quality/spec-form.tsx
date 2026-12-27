'use client';

import { DocumentForm } from '@/components/document-form';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal } from '@/lib/format';
import type { Spec } from './types';

const PATH = '/mutu/spesifikasi';

/** Versi baru. `base` adalah versi yang sedang berlaku, sebagai isian awal. */
export function SpecForm({ base }: { base?: Spec }) {
  const limit = (name: string, label: string, value: string | null | undefined) => ({
    type: 'text' as const,
    name,
    label,
    value: value ? formatDecimal(value) : '',
    maxLength: 20,
  });
  return (
    <DocumentForm
      fields={[
        base
          ? {
              type: 'fixed',
              name: 'item',
              label: 'Item',
              value: `${base.item.code} ${base.item.name}`,
              wide: true,
            }
          : { type: 'item', name: 'itemId', label: 'Item', stockable: true, wide: true },
        {
          type: 'text',
          name: 'notes',
          label: 'Catatan',
          value: base?.notes ?? '',
          maxLength: 500,
          multiline: true,
          wide: true,
        },
      ]}
      {...(base && { lines: base.parameters })}
      lineFields={(line) => [
        {
          type: 'text',
          name: 'name',
          label: 'Parameter',
          value: line?.name ?? '',
          maxLength: 100,
          required: true,
        },
        limit('minValue', 'Batas bawah', line?.minValue),
        {
          ...limit('maxValue', 'Batas atas', line?.maxValue),
          helperText: 'Kosongkan kedua batas bila dinilai dengan mata',
        },
        {
          type: 'text',
          name: 'unit',
          label: 'Satuan ukur',
          value: line?.unit ?? '',
          maxLength: 20,
        },
      ]}
      save={async ({ text, optional, idempotencyKey }, lines) =>
        outcomeOf(
          browserApi.POST('/api/v1/qc-specs', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: {
              itemId: base?.item.id ?? text('itemId'),
              notes: optional('notes'),
              parameters: lines.map((line) => ({
                name: line.text('name'),
                unit: line.optional('unit'),
                minValue: line.optionalMeasure('minValue'),
                maxValue: line.optionalMeasure('maxValue'),
              })),
            },
          }),
        )
      }
      nextPath={(data) => `${PATH}/${(data as Created).id}`}
      cancelPath={base ? `${PATH}/${base.id}` : PATH}
    />
  );
}
