'use client';

import type { Option } from '@/components/list-filter';
import { MasterFormButton } from '@/features/master-data/master-form-button';
import type { Customer } from '@/features/master-data/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { customerBody, customerFields } from './customer-fields';

export function CustomerForm(props: { record?: Customer; paymentTerms: Option[] }) {
  const { record, paymentTerms } = props;
  return (
    <MasterFormButton
      noun="customer"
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
              code: true,
              helperText: 'Kosongkan untuk kode otomatis. Tidak bisa diubah setelah disimpan',
            },
        ...customerFields(record, paymentTerms),
      ]}
      save={(values) =>
        record
          ? outcomeOf(
              browserApi.PUT('/api/v1/customers/{id}', {
                params: { path: { id: record.id } },
                body: { ...customerBody(values), version: record.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/customers', {
                body: { ...customerBody(values), code: values.optional('code') },
              }),
            )
      }
    />
  );
}
