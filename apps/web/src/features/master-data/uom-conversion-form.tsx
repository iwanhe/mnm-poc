'use client';

import type { Option } from '@/components/list-filter';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal, parseDecimal } from '@/lib/format';
import { MasterFormButton } from './master-form-button';
import type { UomConversion } from './types';

interface Props {
  record?: UomConversion;
  uoms: Option[];
}

export function UomConversionForm({ record, uoms }: Props) {
  return (
    <MasterFormButton
      noun="konversi"
      editing={record && `${record.fromUom.code} ke ${record.toUom.code}`}
      fields={[
        record
          ? { type: 'fixed', name: 'fromUomId', label: 'Satuan asal', value: record.fromUom.name }
          : {
              type: 'select',
              name: 'fromUomId',
              label: 'Satuan asal',
              value: '',
              options: uoms,
              required: true,
            },
        {
          type: 'text',
          name: 'factor',
          label: 'Faktor',
          value: record ? formatDecimal(record.factor) : '',
          maxLength: 25,
          required: true,
          inputMode: 'decimal',
          helperText: '1 satuan asal = faktor x satuan tujuan. Desimal memakai koma',
        },
        record
          ? { type: 'fixed', name: 'toUomId', label: 'Satuan tujuan', value: record.toUom.name }
          : {
              type: 'select',
              name: 'toUomId',
              label: 'Satuan tujuan',
              value: '',
              options: uoms,
              required: true,
            },
      ]}
      save={async ({ text }) => {
        const factor = parseDecimal(text('factor'));
        if (!factor) {
          return {
            ok: false,
            problem: 'Faktor belum sesuai.',
            fields: { factor: 'harus angka dengan koma sebagai desimal, misalnya 0,5 atau 1.000' },
          };
        }
        return record
          ? outcomeOf(
              browserApi.PUT('/api/v1/uom-conversions/{id}', {
                params: { path: { id: record.id } },
                body: { factor, version: record.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/uom-conversions', {
                body: { fromUomId: text('fromUomId'), toUomId: text('toUomId'), factor },
              }),
            );
      }}
    />
  );
}
