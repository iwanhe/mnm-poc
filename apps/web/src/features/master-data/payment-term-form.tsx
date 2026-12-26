'use client';

import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { codeField, MasterFormButton, nameField } from './master-form-button';
import type { PaymentTerm } from './types';

interface Props {
  record?: PaymentTerm;
}

export function PaymentTermForm({ record }: Props) {
  return (
    <MasterFormButton
      noun="termin"
      editing={record?.code}
      fields={[
        codeField(record?.code, 20),
        nameField(record?.name, 50),
        {
          type: 'text',
          name: 'days',
          label: 'Jatuh tempo (hari)',
          value: String(record?.days ?? ''),
          maxLength: 3,
          required: true,
          inputMode: 'numeric',
          helperText: '0 berarti tunai, paling lama 365 hari',
        },
      ]}
      save={({ text }) => {
        const body = { name: text('name'), days: Number(text('days')) };
        return record
          ? outcomeOf(
              browserApi.PUT('/api/v1/payment-terms/{id}', {
                params: { path: { id: record.id } },
                body: { ...body, version: record.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/payment-terms', {
                body: { ...body, code: text('code') },
              }),
            );
      }}
    />
  );
}
