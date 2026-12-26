'use client';

import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { codeField, MasterFormButton, nameField } from './master-form-button';
import type { BusinessUnit } from './types';

export function BusinessUnitForm({ record }: { record?: BusinessUnit }) {
  return (
    <MasterFormButton
      noun="Business Unit"
      editing={record?.code}
      fields={[codeField(record?.code, 10), nameField(record?.name)]}
      save={({ text }) =>
        record
          ? outcomeOf(
              browserApi.PUT('/api/v1/business-units/{id}', {
                params: { path: { id: record.id } },
                body: { name: text('name'), version: record.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/business-units', {
                body: { code: text('code'), name: text('name') },
              }),
            )
      }
    />
  );
}
