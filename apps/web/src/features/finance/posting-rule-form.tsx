'use client';

import type { Option } from '@/components/list-filter';
import { MasterFormButton } from '@/features/master-data/master-form-button';
import { optionsOf } from '@/features/master-data/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { POSTING_PURPOSES, type PostingPurpose, type PostingRule } from './types';

export interface RuleOptions {
  accounts: Option[];
  reasonCodes: Option[];
  itemCategories: Option[];
  businessUnits: Option[];
}

export function PostingRuleForm({ record, ...options }: RuleOptions & { record?: PostingRule }) {
  const optional = (name: string, label: string, choices: Option[], all: string) => ({
    type: 'select' as const,
    name,
    label,
    value: '',
    options: [{ value: '', label: all }, ...choices],
  });
  return (
    <MasterFormButton
      noun="aturan"
      editing={record && POSTING_PURPOSES[record.purpose]}
      fields={[
        ...(record
          ? []
          : [
              {
                type: 'select' as const,
                name: 'purpose',
                label: 'Kegunaan',
                value: '',
                options: optionsOf(POSTING_PURPOSES),
                required: true,
              },
              {
                ...optional('reasonCodeId', 'Kode alasan', options.reasonCodes, 'Semua alasan'),
                helperText: 'Hanya untuk barang masuk dan keluar lain-lain',
              },
              optional('itemCategoryId', 'Kategori item', options.itemCategories, 'Semua kategori'),
              optional('businessUnitId', 'Business Unit', options.businessUnits, 'Semua BU'),
            ]),
        {
          type: 'select',
          name: 'accountId',
          label: 'Akun',
          value: record?.account.id ?? '',
          options: options.accounts,
          required: true,
          helperText: record ? 'Berlaku untuk transaksi berikutnya. Jurnal lama tidak berubah' : '',
        },
      ]}
      save={(values) =>
        record
          ? outcomeOf(
              browserApi.PUT('/api/v1/posting-rules/{id}', {
                params: { path: { id: record.id } },
                body: { accountId: values.text('accountId'), version: record.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/posting-rules', {
                body: {
                  purpose: values.text('purpose') as PostingPurpose,
                  reasonCodeId: values.optional('reasonCodeId'),
                  itemCategoryId: values.optional('itemCategoryId'),
                  businessUnitId: values.optional('businessUnitId'),
                  accountId: values.text('accountId'),
                },
              }),
            )
      }
    />
  );
}
