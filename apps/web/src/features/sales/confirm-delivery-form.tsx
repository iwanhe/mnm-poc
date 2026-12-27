'use client';

import { DocumentForm } from '@/components/document-form';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal, today } from '@/lib/format';
import type { Delivery } from './types';

export function ConfirmDeliveryForm({ delivery }: { delivery: Delivery }) {
  const path = `/penjualan/pengiriman/${delivery.id}`;
  return (
    <DocumentForm
      fields={[
        {
          type: 'date',
          name: 'receivedDate',
          label: 'Tanggal diterima',
          value: today(),
          required: true,
          max: today(),
          ...(delivery.shipDate && { min: delivery.shipDate }),
        },
        {
          type: 'text',
          name: 'receiverName',
          label: 'Penerima yang menandatangani',
          value: '',
          maxLength: 100,
          required: true,
        },
        { type: 'text', name: 'notes', label: 'Catatan', value: '', maxLength: 500 },
      ]}
      lines={delivery.lines}
      fixedLines
      lineFields={(line) => [
        {
          type: 'fixed',
          name: 'description',
          label: 'Barang atau jasa',
          value: [line?.description, line?.lotNo].filter(Boolean).join(', '),
        },
        {
          type: 'text',
          name: 'qtyAccepted',
          label: `${delivery.weighed ? 'Berat timbang' : 'Diterima'} (${line?.uom ?? ''})`,
          value: line ? formatDecimal(line.qty) : '',
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
          ...(line && {
            helperText: delivery.weighed
              ? `Menurut catatan ${formatDecimal(line.qty)}. Selisihnya menjadi penyesuaian stok. Isi 0 bila batal diambil.`
              : `Dikirim ${formatDecimal(line.qty)}. Selisihnya kembali ke penahanan.`,
          }),
        },
      ]}
      save={async ({ text, optional }, lines) =>
        outcomeOf(
          browserApi.POST('/api/v1/deliveries/{id}/confirm', {
            params: { path: { id: delivery.id } },
            body: {
              version: delivery.version,
              receivedDate: text('receivedDate'),
              receiverName: text('receiverName'),
              notes: optional('notes'),
              lines: lines.map((line, index) => ({
                id: delivery.lines[index]!.id,
                qtyAccepted: line.decimal('qtyAccepted'),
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
