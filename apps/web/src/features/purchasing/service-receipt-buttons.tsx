'use client';

import { FormButton } from '@/components/form-button';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal, subtractDecimal, today } from '@/lib/format';
import type { Order } from './types';

export function ReceiveServiceButton(props: { order: Order; line: Order['lines'][number] }) {
  const { order, line } = props;
  return (
    <FormButton
      label="Terima jasa"
      ariaLabel={`Terima jasa ${line.item.name}`}
      size="small"
      title={`Terima jasa ${order.vendor.name}`}
      note={`${line.item.code} ${line.item.name}. Nilainya langsung menjadi biaya Job atau proyeknya.`}
      fields={[
        {
          type: 'text',
          name: 'qty',
          label: `Qty selesai (${line.item.uom})`,
          value: formatDecimal(subtractDecimal(line.qty, line.qtyReceived)),
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
        },
        {
          type: 'date',
          name: 'receiptDate',
          label: 'Tanggal selesai',
          value: today(),
          required: true,
          max: today(),
        },
        {
          type: 'text',
          name: 'reference',
          label: 'Nomor surat jalan atau berita acara',
          value: '',
          maxLength: 100,
          required: true,
        },
      ]}
      save={async ({ text, decimal, idempotencyKey }) =>
        outcomeOf(
          browserApi.POST('/api/v1/service-receipts', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: {
              orderId: order.id,
              version: order.version,
              orderLineId: line.id,
              receiptDate: text('receiptDate'),
              reference: text('reference'),
              qty: decimal('qty'),
            },
          }),
        )
      }
    />
  );
}

export function CancelServiceButton(props: {
  order: Order;
  receipt: Order['serviceReceipts'][number];
}) {
  const { order, receipt } = props;
  return (
    <FormButton
      label="Batalkan"
      ariaLabel={`Batalkan ${receipt.docNo}`}
      size="small"
      title={`Batalkan ${receipt.docNo}`}
      note="Biaya Job atau proyeknya berkurang, dan sisa PO terbuka lagi."
      fields={[
        {
          type: 'text',
          name: 'reason',
          label: 'Alasan',
          value: '',
          maxLength: 100,
          required: true,
        },
      ]}
      save={async ({ text }) =>
        outcomeOf(
          browserApi.POST('/api/v1/service-receipts/{id}/cancel', {
            params: { path: { id: receipt.id } },
            body: { version: order.version, reason: text('reason') },
          }),
        )
      }
    />
  );
}
