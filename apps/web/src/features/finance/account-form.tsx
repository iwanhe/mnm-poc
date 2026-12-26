'use client';

import { MasterFormButton, nameField } from '@/features/master-data/master-form-button';
import { optionsOf } from '@/features/master-data/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { type Account, ACCOUNT_TYPES, type AccountType } from './types';

export function AccountForm({ record }: { record?: Account }) {
  return (
    <MasterFormButton
      noun="akun"
      editing={record?.code}
      fields={[
        record
          ? { type: 'fixed', name: 'code', label: 'Kode', value: record.code }
          : {
              type: 'text',
              name: 'code',
              label: 'Kode',
              value: '',
              maxLength: 20,
              required: true,
              helperText: 'Huruf, angka, titik, dan strip. Tidak bisa diubah setelah disimpan',
            },
        nameField(record?.name),
        record
          ? { type: 'fixed', name: 'type', label: 'Jenis', value: ACCOUNT_TYPES[record.type] }
          : {
              type: 'select',
              name: 'type',
              label: 'Jenis',
              value: '',
              options: optionsOf(ACCOUNT_TYPES),
              required: true,
              helperText: 'Tidak bisa diubah setelah disimpan',
            },
      ]}
      save={({ text }) =>
        record
          ? outcomeOf(
              browserApi.PUT('/api/v1/accounts/{id}', {
                params: { path: { id: record.id } },
                body: { name: text('name'), version: record.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/accounts', {
                body: {
                  code: text('code'),
                  name: text('name'),
                  type: text('type') as AccountType,
                },
              }),
            )
      }
    />
  );
}
