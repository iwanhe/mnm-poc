'use client';

import type { Option } from '@/components/list-filter';
import { MasterFormButton, nameField } from '@/features/master-data/master-form-button';
import { optionsOf } from '@/features/master-data/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { TAX_KINDS, type TaxKind, type TaxRate } from './types';

export function TaxRateForm({ record, accounts }: { record?: TaxRate; accounts: Option[] }) {
  return (
    <MasterFormButton
      noun="tarif pajak"
      editing={record?.code}
      fields={
        record
          ? [
              { type: 'fixed', name: 'code', label: 'Kode', value: record.code },
              {
                ...nameField(record.name),
                helperText: 'Bila tarifnya berubah, nonaktifkan yang ini dan buat tarif baru',
              },
            ]
          : [
              {
                type: 'text',
                name: 'code',
                label: 'Kode',
                value: '',
                maxLength: 20,
                required: true,
                code: true,
              },
              nameField(),
              {
                type: 'select',
                name: 'kind',
                label: 'Jenis',
                value: '',
                options: optionsOf(TAX_KINDS),
                required: true,
              },
              {
                type: 'text',
                name: 'rate',
                label: 'Tarif (%)',
                value: '',
                maxLength: 6,
                required: true,
                inputMode: 'decimal',
                helperText: 'Dikalikan nilai sebelum pajak. Tidak bisa diubah setelah disimpan',
              },
              {
                type: 'select',
                name: 'accountId',
                label: 'Akun',
                value: '',
                options: accounts,
                required: true,
              },
            ]
      }
      save={({ text, decimal }) =>
        record
          ? outcomeOf(
              browserApi.PUT('/api/v1/tax-rates/{id}', {
                params: { path: { id: record.id } },
                body: { name: text('name'), version: record.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/tax-rates', {
                body: {
                  code: text('code'),
                  name: text('name'),
                  kind: text('kind') as TaxKind,
                  rate: decimal('rate'),
                  accountId: text('accountId'),
                },
              }),
            )
      }
    />
  );
}
