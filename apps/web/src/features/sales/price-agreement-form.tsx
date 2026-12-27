'use client';

import { DocumentForm } from '@/components/document-form';
import type { FormField } from '@/components/form-field';
import type { Option } from '@/components/list-filter';
import { optionsOf } from '@/features/master-data/types';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { FormValues } from '@/lib/form-values';
import { formatDecimal } from '@/lib/format';
import { type PriceAgreement, type PriceKind, SALES_TYPES, type SalesType } from './types';

interface Props {
  kind: PriceKind;
  record?: PriceAgreement;
  customers: Option[];
  paymentTerms: Option[];
}

const PATH = '/penjualan/harga';

export function PriceAgreementForm({ kind, record, customers, paymentTerms }: Props) {
  const agreement = kind === 'AGREEMENT';

  function save({ text, optional, idempotencyKey }: FormValues, lines: FormValues[]) {
    const body = {
      salesType: text('salesType') as SalesType,
      customerId: optional('customerId'),
      validFrom: text('validFrom'),
      validUntil: optional('validUntil'),
      customerPo: optional('customerPo'),
      paymentTermId: optional('paymentTermId'),
      notes: optional('notes'),
      lines: lines.map((line) => ({
        itemId: line.text('itemId'),
        unitPrice: line.decimal('unitPrice'),
        maxQty: line.optionalDecimal('maxQty'),
      })),
    };
    return record
      ? outcomeOf(
          browserApi.PUT('/api/v1/price-agreements/{id}', {
            params: { path: { id: record.id } },
            body: { ...body, version: record.version },
          }),
        )
      : outcomeOf(
          browserApi.POST('/api/v1/price-agreements', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: { ...body, kind },
          }),
        );
  }

  const agreementFields: FormField[] = [
    {
      type: 'text',
      name: 'customerPo',
      label: 'Nomor PO atau kontrak customer',
      value: record?.customerPo ?? '',
      maxLength: 100,
      required: true,
    },
    {
      type: 'select',
      name: 'paymentTermId',
      label: 'Termin pembayaran',
      value: record?.paymentTerm?.id ?? '',
      options: paymentTerms,
      required: true,
    },
  ];

  return (
    <DocumentForm
      fields={[
        {
          type: 'select',
          name: 'salesType',
          label: 'Tipe penjualan',
          value: record?.salesType ?? '',
          options: optionsOf(SALES_TYPES),
          required: true,
        },
        {
          type: 'select',
          name: 'customerId',
          label: 'Customer',
          value: record?.customer?.id ?? '',
          options: agreement ? customers : [{ value: '', label: 'Semua customer' }, ...customers],
          required: agreement,
          ...(!agreement && { helperText: 'Harga khusus customer mengalahkan harga umum' }),
        },
        {
          type: 'date',
          name: 'validFrom',
          label: 'Berlaku mulai',
          value: record?.validFrom ?? '',
          required: true,
        },
        {
          type: 'date',
          name: 'validUntil',
          label: 'Berlaku sampai',
          value: record?.validUntil ?? '',
          required: agreement,
        },
        ...(agreement ? agreementFields : []),
        {
          type: 'text',
          name: 'notes',
          label: 'Catatan',
          value: record?.notes ?? '',
          maxLength: 1000,
          wide: true,
        },
      ]}
      {...(record && { lines: record.lines })}
      lineFields={(line) => [
        {
          type: 'item',
          name: 'itemId',
          label: 'Item',
          wide: true,
          ...(line && { value: line.item }),
        },
        {
          type: 'text',
          name: 'unitPrice',
          label: 'Harga per satuan stok',
          value: line ? formatDecimal(line.unitPrice) : '',
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
          helperText: 'Rupiah, tanpa PPN',
        },
        ...(agreement
          ? [
              {
                type: 'text' as const,
                name: 'maxQty',
                label: 'Batas qty',
                value: line?.maxQty ? formatDecimal(line.maxQty) : '',
                maxLength: 20,
                inputMode: 'decimal' as const,
                helperText: 'Kosongkan bila tidak dibatasi',
              },
            ]
          : []),
      ]}
      save={save}
      nextPath={(data) => `${PATH}/${record?.id ?? (data as Created).id}`}
      cancelPath={record ? `${PATH}/${record.id}` : PATH}
    />
  );
}
