'use client';

import type { Option } from '@/components/list-filter';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { codeField, MasterFormButton, nameField } from './master-form-button';
import type { Department } from './types';

const SHARED = 'Semua BU (dipakai bersama)';

interface Props {
  record?: Department;
  businessUnits: Option[];
}

export function DepartmentForm({ record, businessUnits }: Props) {
  return (
    <MasterFormButton
      noun="departemen"
      editing={record?.code}
      fields={[
        codeField(record?.code, 20),
        nameField(record?.name),
        record
          ? {
              type: 'fixed',
              name: 'businessUnitId',
              label: 'Business Unit',
              value: record.businessUnit?.name ?? SHARED,
            }
          : {
              type: 'select',
              name: 'businessUnitId',
              label: 'Business Unit',
              value: '',
              options: [{ value: '', label: SHARED }, ...businessUnits],
              helperText: 'Tidak bisa diubah setelah disimpan',
            },
      ]}
      save={({ text, optional }) =>
        record
          ? outcomeOf(
              browserApi.PUT('/api/v1/departments/{id}', {
                params: { path: { id: record.id } },
                body: { name: text('name'), version: record.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/departments', {
                body: {
                  code: text('code'),
                  name: text('name'),
                  businessUnitId: optional('businessUnitId'),
                },
              }),
            )
      }
    />
  );
}
