'use client';

import { MasterFormButton, nameField } from '@/features/master-data/master-form-button';
import { optionsOf } from '@/features/master-data/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import {
  type Account,
  ACCOUNT_TYPES,
  type AccountType,
  CASH_FLOW_GROUPS,
  type CashFlowGroup,
  COST_POOLS,
  type CostPool,
} from './types';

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
        ...(record && record.type !== 'EXPENSE'
          ? []
          : [
              {
                type: 'select' as const,
                name: 'costPool',
                label: 'Dibagi ke Job dan proyek sebagai',
                value: record?.costPool ?? '',
                options: [{ value: '', label: 'Tidak dibagi' }, ...optionsOf(COST_POOLS)],
                helperText: 'Hanya akun beban, misalnya gaji produksi atau penyusutan mesin',
              },
            ]),
        ...(record && (record.type === 'EXPENSE' || record.type === 'REVENUE')
          ? []
          : [
              {
                type: 'select' as const,
                name: 'cashFlow',
                label: 'Kelompok arus kas',
                value: record?.cashFlow ?? '',
                options: [{ value: '', label: 'Menurut jenisnya' }, ...optionsOf(CASH_FLOW_GROUPS)],
                helperText: 'Hanya akun neraca. Ekuitas masuk pendanaan, selain itu operasi',
              },
            ]),
      ]}
      save={({ text, optional }) =>
        record
          ? outcomeOf(
              browserApi.PUT('/api/v1/accounts/{id}', {
                params: { path: { id: record.id } },
                body: {
                  name: text('name'),
                  costPool: optional('costPool') as CostPool | null,
                  cashFlow: optional('cashFlow') as CashFlowGroup | null,
                  version: record.version,
                },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/accounts', {
                body: {
                  code: text('code'),
                  name: text('name'),
                  type: text('type') as AccountType,
                  costPool: optional('costPool') as CostPool | null,
                  cashFlow: optional('cashFlow') as CashFlowGroup | null,
                },
              }),
            )
      }
    />
  );
}
