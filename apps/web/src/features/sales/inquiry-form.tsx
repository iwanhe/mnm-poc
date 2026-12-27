'use client';

import { DocumentForm } from '@/components/document-form';
import type { Option } from '@/components/list-filter';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { FormValues } from '@/lib/form-values';
import { formatDecimal } from '@/lib/format';
import { type Inquiry, QUOTED_TYPES, type SalesType } from './types';

interface Props {
  inquiry?: Inquiry;
  customers: Option[];
  uoms: Option[];
}

const PATH = '/penjualan/inquiry';

export function InquiryForm({ inquiry, customers, uoms }: Props) {
  function save({ text, optional, idempotencyKey }: FormValues, lines: FormValues[]) {
    const body = {
      salesType: text('salesType') as SalesType,
      customerId: text('customerId'),
      needDate: optional('needDate'),
      notes: optional('notes'),
      lines: lines.map((line) => ({
        itemId: line.optional('itemId'),
        description: line.text('description'),
        qty: line.decimal('qty'),
        uomId: line.optional('uomId'),
      })),
    };
    return inquiry
      ? outcomeOf(
          browserApi.PUT('/api/v1/inquiries/{id}', {
            params: { path: { id: inquiry.id } },
            body: { ...body, version: inquiry.version },
          }),
        )
      : outcomeOf(
          browserApi.POST('/api/v1/inquiries', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body,
          }),
        );
  }

  return (
    <DocumentForm
      fields={[
        {
          type: 'select',
          name: 'salesType',
          label: 'Tipe penjualan',
          value: inquiry?.salesType ?? '',
          options: QUOTED_TYPES,
          required: true,
        },
        {
          type: 'select',
          name: 'customerId',
          label: 'Customer',
          value: inquiry?.customer.id ?? '',
          options: customers,
          required: true,
        },
        {
          type: 'date',
          name: 'needDate',
          label: 'Tanggal dibutuhkan',
          value: inquiry?.needDate ?? '',
        },
        {
          type: 'text',
          name: 'notes',
          label: 'Catatan',
          value: inquiry?.notes ?? '',
          maxLength: 1000,
          multiline: true,
          wide: true,
        },
      ]}
      {...(inquiry && { lines: inquiry.lines })}
      lineFields={(line) => [
        {
          type: 'text',
          name: 'description',
          label: 'Spesifikasi',
          value: line?.description ?? '',
          maxLength: 1000,
          required: true,
          multiline: true,
          wide: true,
          helperText: 'Ukuran, bahan, warna, dan finishing',
        },
        {
          type: 'item',
          name: 'itemId',
          label: 'Kode item, bila sudah ada',
          wide: true,
          helperText: 'Biaya baru bisa dihitung setelah produknya punya kode item dan recipe',
          ...(line?.item && { value: line.item }),
        },
        {
          type: 'text',
          name: 'qty',
          label: 'Qty',
          value: line ? formatDecimal(line.qty) : '',
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
        },
        {
          type: 'select',
          name: 'uomId',
          label: 'Satuan',
          value: line && !line.item ? line.uom.id : '',
          options: [{ value: '', label: 'Satuan stok item' }, ...uoms],
        },
      ]}
      save={save}
      nextPath={(data) => `${PATH}/${inquiry?.id ?? (data as Created).id}`}
      cancelPath={inquiry ? `${PATH}/${inquiry.id}` : PATH}
    />
  );
}
