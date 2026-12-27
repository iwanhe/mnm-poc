'use client';

import type { FormField } from '@/components/form-field';
import type { Option } from '@/components/list-filter';
import { MasterFormButton, nameField } from '@/features/master-data/master-form-button';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { BankAccount } from './types';

export function BankAccountForm({
  record,
  accounts,
}: {
  record?: BankAccount;
  accounts: Option[];
}) {
  const content: FormField[] = [
    nameField(record?.name),
    {
      type: 'text',
      name: 'bankName',
      label: 'Bank',
      value: record?.bankName ?? '',
      maxLength: 100,
      helperText: 'Kosongkan untuk kas',
    },
    {
      type: 'text',
      name: 'accountNo',
      label: 'Nomor rekening',
      value: record?.accountNo ?? '',
      maxLength: 40,
    },
  ];
  return (
    <MasterFormButton
      noun="rekening"
      editing={record?.code}
      fields={
        record
          ? [{ type: 'fixed', name: 'code', label: 'Kode', value: record.code }, ...content]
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
              ...content,
              {
                type: 'select',
                name: 'accountId',
                label: 'Akun',
                value: '',
                options: accounts,
                required: true,
                helperText: 'Satu akun untuk satu rekening. Tidak bisa diubah setelah disimpan',
              },
            ]
      }
      save={({ text, optional }) => {
        const body = {
          name: text('name'),
          bankName: optional('bankName'),
          accountNo: optional('accountNo'),
        };
        return record
          ? outcomeOf(
              browserApi.PUT('/api/v1/bank-accounts/{id}', {
                params: { path: { id: record.id } },
                body: { ...body, version: record.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/bank-accounts', {
                body: { ...body, code: text('code'), accountId: text('accountId') },
              }),
            );
      }}
    />
  );
}
