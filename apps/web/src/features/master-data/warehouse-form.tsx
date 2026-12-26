'use client';

import type { Option } from '@/components/list-filter';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { onlyOption } from '@/lib/options';
import { codeField, MasterFormButton, nameField } from './master-form-button';
import type { Warehouse } from './types';

interface Props {
  record?: Warehouse;
  businessUnits: Option[];
}

export function WarehouseForm({ record, businessUnits }: Props) {
  return (
    <MasterFormButton
      noun="gudang"
      editing={record?.code}
      fields={[
        codeField(record?.code, 20),
        nameField(record?.name),
        record
          ? {
              type: 'fixed',
              name: 'businessUnitId',
              label: 'Business Unit',
              value: record.businessUnit.name,
            }
          : {
              type: 'select',
              name: 'businessUnitId',
              label: 'Business Unit',
              value: onlyOption(businessUnits),
              options: businessUnits,
              required: true,
              helperText: 'Tidak bisa diubah setelah disimpan',
            },
        {
          type: 'text',
          name: 'address',
          label: 'Alamat',
          value: record?.address ?? '',
          maxLength: 500,
          multiline: true,
          helperText: 'Transfer antar alamat berbeda dicatat dalam perjalanan sampai diterima',
        },
      ]}
      save={({ text, optional }) => {
        const body = { name: text('name'), address: optional('address') };
        return record
          ? outcomeOf(
              browserApi.PUT('/api/v1/warehouses/{id}', {
                params: { path: { id: record.id } },
                body: { ...body, version: record.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/warehouses', {
                body: { ...body, code: text('code'), businessUnitId: text('businessUnitId') },
              }),
            );
      }}
    />
  );
}
