'use client';

import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { codeField, MasterFormButton, nameField } from './master-form-button';
import { type ReasonCode, REASON_DIRECTIONS, type ReasonDirection, optionsOf } from './types';

interface Props {
  record?: ReasonCode;
}

export function ReasonCodeForm({ record }: Props) {
  return (
    <MasterFormButton
      noun="kode alasan"
      editing={record?.code}
      fields={[
        codeField(record?.code, 20),
        nameField(record?.name, 100),
        {
          type: 'select',
          name: 'direction',
          label: 'Arah',
          value: record?.direction ?? 'BOTH',
          options: optionsOf(REASON_DIRECTIONS),
          required: true,
        },
        {
          type: 'switch',
          name: 'zeroValue',
          label: 'Bernilai nol',
          value: record?.zeroValue ?? false,
          helperText: 'Hanya mencatat jumlah, tanpa nilai persediaan',
        },
        {
          type: 'switch',
          name: 'customerOwned',
          label: 'Stok milik customer',
          value: record?.customerOwned ?? false,
          helperText: 'Harus bernilai nol, karena bukan aset perusahaan',
        },
      ]}
      save={({ text, checked }) => {
        const body = {
          name: text('name'),
          direction: text('direction') as ReasonDirection,
          zeroValue: checked('zeroValue'),
          customerOwned: checked('customerOwned'),
        };
        return record
          ? outcomeOf(
              browserApi.PUT('/api/v1/reason-codes/{id}', {
                params: { path: { id: record.id } },
                body: { ...body, version: record.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/reason-codes', {
                body: { ...body, code: text('code') },
              }),
            );
      }}
    />
  );
}
