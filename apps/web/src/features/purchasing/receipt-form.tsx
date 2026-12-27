'use client';

import { DocumentForm } from '@/components/document-form';
import type { Option } from '@/components/list-filter';
import type { Created } from '@/features/requests/types';
import { placeOf } from '@/features/stock/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal, subtractDecimal, today } from '@/lib/format';
import { onlyOption } from '@/lib/options';
import type { Order } from './types';

type Line = Order['lines'][number];

const openQty = ({ qty, qtyReceived }: Line) => subtractDecimal(qty, qtyReceived);

/** Satu barang yang datang dalam beberapa lot ditulis di beberapa baris. */
export function ReceiptForm({ order, places }: { order: Order; places: Option[] }) {
  const goods = order.lines.filter((line) => !line.service);
  const open = goods.filter((line) => Number(openQty(line)) > 0);
  const items = goods.map((line) => ({
    value: line.id,
    label: `${line.item.code} ${line.item.name}, sisa ${formatDecimal(openQty(line))} ${line.item.uom}`,
  }));
  return (
    <DocumentForm
      fields={[
        {
          type: 'date',
          name: 'receiptDate',
          label: 'Tanggal terima',
          value: today(),
          required: true,
          max: today(),
        },
        {
          type: 'text',
          name: 'deliveryNote',
          label: 'Nomor surat jalan',
          value: '',
          maxLength: 50,
          required: true,
        },
      ]}
      lines={open}
      lineFields={(line) => [
        {
          type: 'select',
          name: 'orderLineId',
          label: 'Barang',
          value: line?.id ?? onlyOption(items),
          options: items,
          required: true,
          wide: true,
        },
        {
          type: 'text',
          name: 'qty',
          label: 'Qty diterima',
          value: line ? formatDecimal(openQty(line)) : '',
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
        },
        {
          type: 'select',
          name: 'locationId',
          label: 'Lokasi',
          value: onlyOption(places),
          options: places,
          required: true,
        },
        {
          type: 'text',
          name: 'lotNo',
          label: 'Nomor lot',
          value: '',
          maxLength: 50,
          helperText: 'Wajib untuk item yang memakai lot',
        },
      ]}
      save={async ({ text, idempotencyKey }, values) =>
        outcomeOf(
          browserApi.POST('/api/v1/goods-receipts', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: {
              orderId: order.id,
              version: order.version,
              receiptDate: text('receiptDate'),
              deliveryNote: text('deliveryNote'),
              lines: values.map((value) => ({
                orderLineId: value.text('orderLineId'),
                qty: value.decimal('qty'),
                ...placeOf(value.text('locationId')),
                lotNo: value.optional('lotNo'),
              })),
            },
          }),
        )
      }
      nextPath={(data) => `/pembelian/penerimaan/${(data as Created).id}`}
      cancelPath={`/pembelian/po/${order.id}`}
    />
  );
}
