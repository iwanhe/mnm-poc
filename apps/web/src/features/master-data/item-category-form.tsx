'use client';

import type { Option } from '@/components/list-filter';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal } from '@/lib/format';
import { codeField, MasterFormButton, nameField } from './master-form-button';
import {
  type ItemCategory,
  LOT_STATUSES,
  type LotStatus,
  MATERIAL_GROUPS,
  type MaterialGroup,
  optionsOf,
} from './types';

interface Props {
  record?: ItemCategory;
  itemTypes: Option[];
}

export function ItemCategoryForm({ record, itemTypes }: Props) {
  return (
    <MasterFormButton
      noun="kategori item"
      editing={record?.code}
      fields={[
        codeField(record?.code, 3, '3 karakter, bagian kedua kode item. '),
        nameField(record?.name, 100),
        record
          ? {
              type: 'fixed',
              name: 'itemTypeId',
              label: 'Tipe item',
              value: `${record.itemType.code} - ${record.itemType.name}`,
            }
          : {
              type: 'select',
              name: 'itemTypeId',
              label: 'Tipe item',
              value: '',
              options: itemTypes,
              required: true,
              helperText: 'Tidak bisa diubah setelah disimpan',
            },
        {
          type: 'select',
          name: 'defaultLotStatus',
          label: 'Status lot saat diterima',
          value: record?.defaultLotStatus ?? 'PASS',
          options: optionsOf(LOT_STATUSES),
          required: true,
        },
        {
          type: 'select',
          name: 'materialGroup',
          label: 'Kelompok biaya material',
          value: record?.materialGroup ?? 'OTHER',
          options: optionsOf(MATERIAL_GROUPS),
          required: true,
          helperText: 'Untuk rincian estimasi dan biaya Job',
        },
        {
          type: 'text',
          name: 'costClass',
          label: 'Kelas biaya',
          value: record?.costClass ?? 'UNM',
          maxLength: 20,
          required: true,
          code: true,
        },
        {
          type: 'text',
          name: 'overReceiptPct',
          label: 'Toleransi kelebihan kiriman (%)',
          value: formatDecimal(record?.overReceiptPct ?? '0'),
          maxLength: 6,
          required: true,
          inputMode: 'decimal',
          helperText: 'Nol berarti tidak boleh lebih dari PO',
        },
      ]}
      save={({ text, decimal }) => {
        const body = {
          name: text('name'),
          defaultLotStatus: text('defaultLotStatus') as LotStatus,
          costClass: text('costClass'),
          overReceiptPct: decimal('overReceiptPct'),
          materialGroup: text('materialGroup') as MaterialGroup,
        };
        return record
          ? outcomeOf(
              browserApi.PUT('/api/v1/item-categories/{id}', {
                params: { path: { id: record.id } },
                body: { ...body, version: record.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/item-categories', {
                body: { ...body, code: text('code'), itemTypeId: text('itemTypeId') },
              }),
            );
      }}
    />
  );
}
