'use client';

import { CommandButtons } from '@/components/command-buttons';
import { FormButton } from '@/components/form-button';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { CustomerReceipt } from './types';

export function CancelReceiptButton({ receipt }: { receipt: CustomerReceipt }) {
  if (!receipt.commands.includes('cancel')) return null;
  return (
    <CommandButtons
      docNo={receipt.receiptNo}
      commands={[
        {
          label: 'Batalkan',
          explanation:
            'Dipakai bila uangnya tidak jadi masuk, misalnya giro ditolak. Semua alokasinya ikut batal, dan fakturnya terbuka lagi.',
          secondary: true,
          note: { label: 'Alasan', required: true },
          send: (reason: string) =>
            outcomeOf(
              browserApi.POST('/api/v1/customer-receipts/{id}/cancel', {
                params: { path: { id: receipt.id } },
                body: { version: receipt.version, reason },
              }),
            ),
        },
      ]}
    />
  );
}

export function CancelAllocationButton(props: {
  receipt: CustomerReceipt;
  allocation: CustomerReceipt['allocations'][number];
}) {
  const { receipt, allocation } = props;
  return (
    <FormButton
      label="Batalkan"
      ariaLabel={`Batalkan alokasi ${allocation.invoice.docNo}`}
      size="small"
      title={`Batalkan alokasi ${allocation.invoice.docNo}`}
      note="Uangnya kembali menjadi uang muka customer."
      fields={[
        {
          type: 'text',
          name: 'reason',
          label: 'Alasan',
          value: '',
          maxLength: 500,
          required: true,
        },
      ]}
      save={async ({ text }) =>
        outcomeOf(
          browserApi.POST('/api/v1/customer-receipts/{id}/allocations/{allocationId}/cancel', {
            params: { path: { id: receipt.id, allocationId: allocation.id } },
            body: { version: receipt.version, reason: text('reason') },
          }),
        )
      }
    />
  );
}
