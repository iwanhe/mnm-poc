'use client';

import { DocumentForm } from '@/components/document-form';
import type { Option } from '@/components/list-filter';
import type { Lot } from '@/features/stock/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { onlyOption } from '@/lib/options';
import { isMeasured, limitsOf, type Spec } from './types';

type Line = Spec['parameters'][number] | { id: null; name: string };

interface Props {
  lot: Lot;
  spec: Spec | null;
  /** Kosong untuk hasil produksi, karena sampelnya tidak mengurangi stok. */
  balances: Option[];
  departments: Option[];
}

const JUDGEMENTS = [
  { value: 'ok', label: 'Sesuai' },
  { value: 'no', label: 'Tidak sesuai' },
];

export function InspectionForm({ lot, spec, balances, departments }: Props) {
  const path = `/stok/lot/${lot.id}`;
  const lines: Line[] = spec?.parameters ?? [{ id: null, name: 'Penilaian umum' }];
  return (
    <DocumentForm
      fields={[
        {
          type: 'fixed',
          name: 'item',
          label: 'Item',
          value: `${lot.item.code} ${lot.item.name}`,
          wide: true,
        },
        ...(balances.length > 0
          ? [
              {
                type: 'text' as const,
                name: 'sampleQty',
                label: `Sampel yang habis dipakai (${lot.item.uom})`,
                value: '',
                maxLength: 20,
                inputMode: 'decimal' as const,
                helperText: 'Kosongkan bila tidak mengurangi stok',
              },
              {
                type: 'select' as const,
                name: 'balanceId',
                label: 'Sampel diambil dari',
                value: onlyOption(balances),
                options: balances,
              },
              {
                type: 'select' as const,
                name: 'departmentId',
                label: 'Dibebankan ke departemen',
                value: onlyOption(departments),
                options: departments,
              },
            ]
          : []),
        { type: 'text', name: 'notes', label: 'Catatan', value: '', maxLength: 500, wide: true },
      ]}
      lines={lines}
      fixedLines
      lineFields={(line) => {
        const measured = line !== undefined && 'minValue' in line && isMeasured(line);
        return [
          {
            type: 'fixed',
            name: 'parameter',
            label: 'Parameter',
            value: line?.name ?? '',
            ...(line && 'minValue' in line && { helperText: limitsOf(line) }),
          },
          measured
            ? {
                type: 'text',
                name: 'value',
                label: `Hasil ukur${line.unit ? ` (${line.unit})` : ''}`,
                value: '',
                maxLength: 20,
                required: true,
              }
            : {
                type: 'select',
                name: 'ok',
                label: 'Penilaian',
                value: '',
                options: JUDGEMENTS,
                required: true,
              },
          { type: 'text', name: 'note', label: 'Keterangan', value: '', maxLength: 200 },
        ];
      }}
      save={async ({ text, optional, optionalDecimal, idempotencyKey }, values) => {
        const sampleQty = balances.length > 0 ? optionalDecimal('sampleQty') : null;
        return outcomeOf(
          browserApi.POST('/api/v1/lots/{id}/inspections', {
            params: { path: { id: lot.id }, header: { 'Idempotency-Key': idempotencyKey } },
            body: {
              version: lot.version,
              notes: optional('notes'),
              results: values.map((value, index) => ({
                parameterId: lines[index]!.id,
                value: value.optionalMeasure('value'),
                ok: value.text('ok') ? value.text('ok') === 'ok' : null,
                note: value.optional('note'),
              })),
              sample: sampleQty
                ? {
                    qty: sampleQty,
                    balanceId: text('balanceId'),
                    departmentId: text('departmentId'),
                  }
                : null,
            },
          }),
        );
      }}
      nextPath={() => path}
      cancelPath={path}
    />
  );
}
