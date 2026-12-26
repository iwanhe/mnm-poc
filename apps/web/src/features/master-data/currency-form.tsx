'use client';

import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { codeField, MasterFormButton, nameField } from './master-form-button';
import type { Currency } from './types';

interface Props {
  record?: Currency;
}

export function CurrencyForm({ record }: Props) {
  return (
    <MasterFormButton
      noun="mata uang"
      editing={record?.code}
      fields={[codeField(record?.code, 3, '3 huruf, misalnya IDR. '), nameField(record?.name, 50)]}
      save={({ text }) => {
        const body = { name: text('name') };
        return record
          ? outcomeOf(
              browserApi.PUT('/api/v1/currencies/{id}', {
                params: { path: { id: record.id } },
                body: { ...body, version: record.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/currencies', {
                body: { ...body, code: text('code') },
              }),
            );
      }}
    />
  );
}
