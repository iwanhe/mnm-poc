'use client';

import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { codeField, MasterFormButton, nameField } from './master-form-button';
import type { ItemType } from './types';

interface Props {
  record?: ItemType;
}

export function ItemTypeForm({ record }: Props) {
  return (
    <MasterFormButton
      noun="tipe item"
      editing={record?.code}
      fields={[
        codeField(record?.code, 2, '2 karakter, menjadi awal kode item. '),
        nameField(record?.name, 50),
        {
          type: 'switch',
          name: 'stockable',
          label: 'Masuk stok',
          value: record?.stockable ?? true,
          helperText: 'Bawaan untuk item baru',
        },
        {
          type: 'switch',
          name: 'lotControl',
          label: 'Pakai lot',
          value: record?.lotControl ?? false,
          helperText: 'Bawaan untuk item baru',
        },
      ]}
      save={({ text, checked }) => {
        const body = {
          name: text('name'),
          stockable: checked('stockable'),
          lotControl: checked('lotControl'),
        };
        return record
          ? outcomeOf(
              browserApi.PUT('/api/v1/item-types/{id}', {
                params: { path: { id: record.id } },
                body: { ...body, version: record.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/item-types', {
                body: { ...body, code: text('code') },
              }),
            );
      }}
    />
  );
}
