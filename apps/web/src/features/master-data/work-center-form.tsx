'use client';

import type { Option } from '@/components/list-filter';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { onlyOption } from '@/lib/options';
import { codeField, MasterFormButton, nameField } from './master-form-button';
import type { WorkCenter } from './types';

interface Props {
  record?: WorkCenter;
  businessUnits: Option[];
}

export function WorkCenterForm({ record, businessUnits }: Props) {
  return (
    <MasterFormButton
      noun="mesin"
      editing={record?.code}
      fields={[
        codeField(record?.code, 20),
        nameField(record?.name),
        record
          ? {
              type: 'fixed',
              name: 'businessUnitId',
              label: 'Business Unit',
              value: record.businessUnit.name,
            }
          : {
              type: 'select',
              name: 'businessUnitId',
              label: 'Business Unit',
              value: onlyOption(businessUnits),
              options: businessUnits,
              required: true,
              helperText: 'Tidak bisa diubah setelah disimpan',
            },
      ]}
      save={({ text }) =>
        record
          ? outcomeOf(
              browserApi.PUT('/api/v1/work-centers/{id}', {
                params: { path: { id: record.id } },
                body: { name: text('name'), version: record.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/work-centers', {
                body: {
                  code: text('code'),
                  name: text('name'),
                  businessUnitId: text('businessUnitId'),
                },
              }),
            )
      }
    />
  );
}
