'use client';

import { DocumentForm, lineSection } from '@/components/document-form';
import type { Option } from '@/components/list-filter';
import { placeOf } from '@/features/stock/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { today } from '@/lib/format';
import { onlyOption } from '@/lib/options';
import type { JobProduction } from './types';

interface Props {
  production: JobProduction;
  places: Option[];
  uoms: Option[];
}

export function ReportForm({ production, places, uoms }: Props) {
  const { job, item, operations } = production;
  const path = `/produksi/job/${job.id}`;
  const options = operations.map(({ id, name, workCenter }) => ({
    value: id,
    label: `${name} (${workCenter?.name ?? 'vendor'})`,
  }));
  const number = (name: string, label: string, helperText?: string) => ({
    type: 'text' as const,
    name,
    label,
    value: '',
    maxLength: 20,
    inputMode: 'decimal' as const,
    ...(helperText && { helperText }),
  });

  return (
    <DocumentForm
      fields={[
        {
          type: 'select',
          name: 'operationId',
          label: 'Proses',
          value: onlyOption(options),
          options,
          required: true,
        },
        {
          type: 'date',
          name: 'reportDate',
          label: 'Tanggal',
          value: today(),
          required: true,
          max: today(),
        },
        {
          type: 'select',
          name: 'shift',
          label: 'Shift',
          value: '1',
          options: ['1', '2', '3'].map((value) => ({ value, label: `Shift ${value}` })),
          required: true,
        },
        number('qtyGood', `Hasil baik (${item.uom})`),
        number('qtyReject', `Reject (${item.uom})`),
        number('machineHours', 'Jam mesin', 'Kosongkan bila belum dicatat'),
        number('labourHours', 'Jam orang', 'Jumlah jam semua orang'),
        { type: 'text', name: 'notes', label: 'Catatan', value: '', maxLength: 500 },
      ]}
      sections={[
        lineSection({
          name: 'sideOutputs',
          title: 'Waste dan hasil samping',
          noun: 'Barang',
          optional: true,
          lineFields: () => [
            { type: 'item', name: 'itemId', label: 'Item', stockable: true, wide: true },
            { ...number('qty', 'Qty'), required: true },
            {
              type: 'select',
              name: 'uomId',
              label: 'Satuan',
              value: '',
              options: [{ value: '', label: 'Satuan stok item' }, ...uoms],
            },
            {
              type: 'select',
              name: 'place',
              label: 'Lokasi',
              value: onlyOption(places),
              options: places,
              required: true,
            },
          ],
        }),
      ]}
      save={async ({ text, optional, optionalDecimal, idempotencyKey }, _, sections) =>
        outcomeOf(
          browserApi.POST('/api/v1/jobs/{id}/reports', {
            params: { path: { id: job.id }, header: { 'Idempotency-Key': idempotencyKey } },
            body: {
              operationId: text('operationId'),
              reportDate: text('reportDate'),
              shift: Number(text('shift')),
              qtyGood: optionalDecimal('qtyGood') ?? '0',
              qtyReject: optionalDecimal('qtyReject') ?? '0',
              machineHours: optionalDecimal('machineHours') ?? '0',
              labourHours: optionalDecimal('labourHours') ?? '0',
              notes: optional('notes'),
              sideOutputs: sections.sideOutputs!.map((line) => ({
                itemId: line.text('itemId'),
                qty: line.decimal('qty'),
                uomId: line.optional('uomId'),
                ...placeOf(line.text('place')),
              })),
            },
          }),
        )
      }
      nextPath={() => path}
      cancelPath={path}
    />
  );
}
