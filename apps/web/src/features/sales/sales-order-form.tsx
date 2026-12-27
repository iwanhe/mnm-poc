'use client';

import { DocumentForm } from '@/components/document-form';
import type { Option } from '@/components/list-filter';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { FormValues } from '@/lib/form-values';
import { formatDecimal } from '@/lib/format';
import type { OrderSource, PriceOption } from './price-options';
import type { SalesOrder } from './types';

interface Props {
  from: OrderSource;
  prices: PriceOption[];
  order?: SalesOrder;
  /** Hanya untuk price list; sumber lain sudah punya termin. */
  paymentTerms: Option[];
  cancelPath: string;
}

interface Line {
  priceLineId: string;
  qty: string;
  dueDate: string;
  overPct: string;
  underPct: string;
}

export function SalesOrderForm({ from, prices, order, paymentTerms, cancelPath }: Props) {
  const lines: Line[] | undefined =
    order?.lines ??
    (from.source === 'PRICE_LIST'
      ? undefined
      : prices
          .filter(({ remaining }) => remaining === null || Number(remaining) > 0)
          .map(({ value, remaining }) => ({
            priceLineId: value,
            qty: remaining ?? '',
            dueDate: '',
            overPct: '0',
            underPct: '0',
          })));

  function save({ text, optional, idempotencyKey }: FormValues, values: FormValues[]) {
    const body = {
      customerPo: text('customerPo'),
      paymentTermId: optional('paymentTermId'),
      notes: optional('notes'),
      lines: values.map((value) => ({
        priceLineId: value.text('priceLineId'),
        qty: value.decimal('qty'),
        dueDate: value.text('dueDate'),
        overPct: value.decimal('overPct'),
        underPct: value.decimal('underPct'),
      })),
    };
    return order
      ? outcomeOf(
          browserApi.PUT('/api/v1/sales-orders/{id}', {
            params: { path: { id: order.id } },
            body: { ...body, version: order.version },
          }),
        )
      : outcomeOf(
          browserApi.POST('/api/v1/sales-orders', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: {
              ...body,
              source: from.source,
              sourceId: from.source === 'PRICE_LIST' ? null : from.id,
              salesType: from.source === 'PRICE_LIST' ? from.salesType : null,
              customerId: from.source === 'PRICE_LIST' ? from.customerId : null,
            },
          }),
        );
  }

  const percent = (name: string, label: string, value = '0') => ({
    type: 'text' as const,
    name,
    label,
    value: formatDecimal(value),
    maxLength: 6,
    required: true,
    inputMode: 'decimal' as const,
  });

  return (
    <DocumentForm
      fields={[
        {
          type: 'text',
          name: 'customerPo',
          label: 'Nomor PO customer',
          value: order?.customerPo ?? '',
          maxLength: 100,
          required: true,
        },
        ...(from.source === 'PRICE_LIST'
          ? [
              {
                type: 'select' as const,
                name: 'paymentTermId',
                label: 'Termin pembayaran',
                value: order?.paymentTerm.id ?? '',
                options: paymentTerms,
                required: true,
              },
            ]
          : []),
        {
          type: 'text',
          name: 'notes',
          label: 'Catatan',
          value: order?.notes ?? '',
          maxLength: 1000,
          wide: true,
        },
      ]}
      lines={lines}
      lineFields={(line) => {
        const remaining = prices.find(({ value }) => value === line?.priceLineId)?.remaining;
        return [
          {
            type: 'select',
            name: 'priceLineId',
            label: 'Barang atau jasa',
            // Harga lama yang sudah diganti dikosongkan, supaya dipilih ulang.
            value: prices.some(({ value }) => value === line?.priceLineId) ? line!.priceLineId : '',
            options: prices,
            required: true,
            wide: true,
          },
          {
            type: 'text',
            name: 'qty',
            label: 'Qty',
            value: line?.qty ? formatDecimal(line.qty) : '',
            maxLength: 20,
            required: true,
            inputMode: 'decimal',
            ...(remaining && { helperText: `Sisa yang belum dipesan ${formatDecimal(remaining)}` }),
          },
          {
            type: 'date',
            name: 'dueDate',
            label: 'Tanggal kirim',
            value: line?.dueDate ?? '',
            required: true,
          },
          percent('overPct', 'Toleransi kirim lebih (%)', line?.overPct),
          percent('underPct', 'Toleransi kirim kurang (%)', line?.underPct),
        ];
      }}
      save={save}
      nextPath={(data) => `/penjualan/so/${order?.id ?? (data as Created).id}`}
      cancelPath={cancelPath}
    />
  );
}
