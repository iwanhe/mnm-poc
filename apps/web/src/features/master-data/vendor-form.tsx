'use client';

import type { Option } from '@/components/list-filter';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { codeField, MasterFormButton, nameField } from './master-form-button';
import { type Vendor, VENDOR_TYPES, type VendorType, optionsOf } from './types';

interface Props {
  record?: Vendor;
  paymentTerms: Option[];
}

export function VendorForm({ record, paymentTerms }: Props) {
  return (
    <MasterFormButton
      noun="vendor"
      editing={record?.code}
      fields={[
        codeField(record?.code, 20),
        nameField(record?.name, 100),
        {
          type: 'select',
          name: 'type',
          label: 'Tipe',
          value: record?.type ?? 'GOODS',
          options: optionsOf(VENDOR_TYPES),
          required: true,
        },
        {
          type: 'text',
          name: 'npwp',
          label: 'NPWP',
          value: record?.npwp ?? '',
          maxLength: 25,
          inputMode: 'numeric',
          helperText: '15 atau 16 angka; titik dan strip boleh ikut diketik',
        },
        { type: 'text', name: 'city', label: 'Kota', value: record?.city ?? '', maxLength: 100 },
        {
          type: 'text',
          name: 'phone',
          label: 'Telepon',
          value: record?.phone ?? '',
          maxLength: 25,
          inputMode: 'tel',
        },
        {
          type: 'select',
          name: 'paymentTermId',
          label: 'Termin pembayaran',
          value: paymentTerms.some(({ value }) => value === record?.paymentTerm?.id)
            ? (record?.paymentTerm?.id ?? '')
            : '',
          options: [{ value: '', label: 'Belum ditentukan' }, ...paymentTerms],
        },
      ]}
      save={({ text, optional }) => {
        const body = {
          name: text('name'),
          type: text('type') as VendorType,
          npwp: optional('npwp'),
          city: optional('city'),
          phone: optional('phone'),
          paymentTermId: optional('paymentTermId'),
        };
        return record
          ? outcomeOf(
              browserApi.PUT('/api/v1/vendors/{id}', {
                params: { path: { id: record.id } },
                body: { ...body, version: record.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/vendors', {
                body: { ...body, code: text('code') },
              }),
            );
      }}
    />
  );
}
