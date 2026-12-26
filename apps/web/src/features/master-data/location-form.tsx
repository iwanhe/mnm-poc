'use client';

import type { Option } from '@/components/list-filter';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { onlyOption } from '@/lib/options';
import { codeField, MasterFormButton, nameField } from './master-form-button';
import { type Location, LOCATION_TYPES, type LocationType, optionsOf } from './types';

interface Props {
  record?: Location;
  warehouses: Option[];
}

export function LocationForm({ record, warehouses }: Props) {
  return (
    <MasterFormButton
      noun="lokasi"
      editing={record?.code}
      fields={[
        codeField(record?.code, 30),
        nameField(record?.name),
        record
          ? {
              type: 'fixed',
              name: 'warehouseId',
              label: 'Gudang',
              value: `${record.warehouse.code} - ${record.warehouse.name}`,
            }
          : {
              type: 'select',
              name: 'warehouseId',
              label: 'Gudang',
              value: onlyOption(warehouses),
              options: warehouses,
              required: true,
              helperText: 'Tidak bisa diubah setelah disimpan',
            },
        {
          type: 'select',
          name: 'type',
          label: 'Tipe lokasi',
          value: record?.type ?? 'RM',
          options: optionsOf(LOCATION_TYPES),
          required: true,
        },
        {
          type: 'text',
          name: 'ioCode',
          label: 'Kode IO',
          value: record?.ioCode ?? '',
          maxLength: 3,
          code: true,
          helperText: 'Opsional, 3 karakter. Dipakai untuk penomoran Job',
        },
        {
          type: 'switch',
          name: 'binControl',
          label: 'Pakai bin',
          value: record?.binControl ?? false,
          helperText: 'Stok wajib dicatat per bin. Tidak bisa dimatikan setelah ada bin',
        },
      ]}
      save={({ text, optional, checked }) => {
        const body = {
          name: text('name'),
          type: text('type') as LocationType,
          ioCode: optional('ioCode'),
          binControl: checked('binControl'),
        };
        return record
          ? outcomeOf(
              browserApi.PUT('/api/v1/locations/{id}', {
                params: { path: { id: record.id } },
                body: { ...body, version: record.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/locations', {
                body: { ...body, code: text('code'), warehouseId: text('warehouseId') },
              }),
            );
      }}
    />
  );
}
