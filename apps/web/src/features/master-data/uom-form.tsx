'use client';

import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { codeField, MasterFormButton, nameField } from './master-form-button';
import type { Uom } from './types';

interface Props {
  record?: Uom;
}

export function UomForm({ record }: Props) {
  return (
    <MasterFormButton
      noun="satuan"
      editing={record?.code}
      fields={[codeField(record?.code, 10), nameField(record?.name, 50)]}
      save={({ text }) => {
        const body = { name: text('name') };
        return record
          ? outcomeOf(
              browserApi.PUT('/api/v1/uoms/{id}', {
                params: { path: { id: record.id } },
                body: { ...body, version: record.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/uoms', {
                body: { ...body, code: text('code') },
              }),
            );
      }}
    />
  );
}
