'use client';

import { DocumentForm } from '@/components/document-form';
import type { Option } from '@/components/list-filter';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal } from '@/lib/format';
import type { Quotation, Rfq } from './types';

interface Props {
  rfq: Rfq;
  /** Penawaran yang diganti; kosong berarti vendor baru. */
  quotation?: Quotation | undefined;
  vendors: Option[];
}

export function QuotationForm({ rfq, quotation, vendors }: Props) {
  const path = `/pembelian/rfq/${rfq.id}`;
  const priceOf = (lineId: string) =>
    quotation?.prices.find((price) => price.rfqLineId === lineId)?.unitPrice;
  return (
    <DocumentForm
      fields={[
        {
          type: 'select',
          name: 'vendorId',
          label: 'Vendor',
          value: quotation?.vendor.id ?? '',
          options: vendors,
          required: true,
        },
        {
          type: 'text',
          name: 'quoteNo',
          label: 'Nomor penawaran',
          value: quotation?.quoteNo ?? '',
          maxLength: 50,
        },
        {
          type: 'date',
          name: 'validUntil',
          label: 'Berlaku sampai',
          value: quotation?.validUntil ?? '',
        },
        {
          type: 'text',
          name: 'notes',
          label: 'Catatan',
          value: quotation?.notes ?? '',
          maxLength: 500,
          wide: true,
          helperText: 'Misalnya waktu kirim atau syarat pembelian',
        },
      ]}
      fixedLines
      lines={rfq.lines}
      lineFields={(line) => {
        const price = line && priceOf(line.id);
        return [
          {
            type: 'fixed',
            name: 'item',
            label: 'Barang',
            value: line
              ? `${line.item.code} ${line.item.name} | ${formatDecimal(line.qty)} ${line.item.uom}`
              : '',
            wide: true,
          },
          {
            type: 'text',
            name: 'unitPrice',
            label: 'Harga satuan',
            value: price ? formatDecimal(price) : '',
            maxLength: 20,
            required: true,
            inputMode: 'decimal',
            helperText: 'Rupiah, tanpa PPN dan ongkos kirim',
          },
        ];
      }}
      save={async ({ text, optional }, values) =>
        outcomeOf(
          browserApi.PUT('/api/v1/rfqs/{id}/quotations', {
            params: { path: { id: rfq.id } },
            body: {
              version: rfq.version,
              vendorId: text('vendorId'),
              quoteNo: optional('quoteNo'),
              validUntil: optional('validUntil'),
              notes: optional('notes'),
              prices: values.map((value, index) => ({
                rfqLineId: rfq.lines[index]!.id,
                unitPrice: value.decimal('unitPrice'),
              })),
            },
          }),
        )
      }
      nextPath={() => path}
      cancelPath={path}
    />
  );
}
