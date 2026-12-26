import type { components } from '@mbms/api-client';
import type { FormField, FormValues } from '@/components/form-drawer';
import type { Option } from '@/components/list-filter';

type TextFormField = Extract<FormField, { type: 'text' }>;
type Data = components['schemas']['CustomerDataDto'];

/** Isian data customer, dipakai master dan request customer. */
export function customerFields(data: Data | undefined, paymentTerms: Option[]): FormField[] {
  const text = (
    name: string,
    label: string,
    value: string | null | undefined,
    maxLength: number,
    more: Partial<TextFormField> = {},
  ): TextFormField => ({ type: 'text', name, label, value: value ?? '', maxLength, ...more });
  return [
    text('name', 'Nama', data?.name, 100, { required: true }),
    text('npwp', 'NPWP', data?.npwp, 25, {
      inputMode: 'numeric',
      helperText: '15 atau 16 angka; titik dan strip boleh ikut diketik',
    }),
    text('nitku', 'NITKU', data?.nitku, 30, { inputMode: 'numeric', helperText: '22 angka' }),
    text('address', 'Alamat', data?.address, 500, { multiline: true }),
    text('city', 'Kota', data?.city, 100),
    text('contactPerson', 'Nama kontak', data?.contactPerson, 100),
    text('phone', 'Telepon', data?.phone, 25, { inputMode: 'tel' }),
    text('email', 'Email', data?.email, 100),
    {
      type: 'select',
      name: 'paymentTermId',
      label: 'Termin pembayaran',
      value: paymentTerms.some(({ value }) => value === data?.paymentTerm.id)
        ? data!.paymentTerm.id
        : '',
      options: paymentTerms,
      required: true,
    },
  ];
}

export const customerBody = ({ text, optional }: FormValues) => ({
  name: text('name'),
  npwp: optional('npwp'),
  nitku: optional('nitku'),
  address: optional('address'),
  city: optional('city'),
  contactPerson: optional('contactPerson'),
  phone: optional('phone'),
  email: optional('email'),
  paymentTermId: text('paymentTermId'),
});
