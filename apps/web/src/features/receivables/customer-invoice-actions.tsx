'use client';

import { CommandButtons } from '@/components/command-buttons';
import { FormButton } from '@/components/form-button';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { CustomerInvoice } from './types';

export function CustomerInvoiceActions({ invoice }: { invoice: CustomerInvoice }) {
  const params = { path: { id: invoice.id } };
  const { version, commands } = invoice;
  return (
    <>
      {commands.includes('update') && (
        <FormButton
          label="Faktur pajak"
          variant="outlined"
          title={`Faktur pajak ${invoice.invoiceNo}`}
          fields={[
            {
              type: 'text',
              name: 'taxInvoiceNo',
              label: 'Nomor faktur pajak',
              value: invoice.taxInvoiceNo ?? '',
              maxLength: 50,
            },
            {
              type: 'text',
              name: 'notes',
              label: 'Catatan',
              value: invoice.notes ?? '',
              maxLength: 500,
            },
          ]}
          save={async ({ optional }) =>
            outcomeOf(
              browserApi.PUT('/api/v1/customer-invoices/{id}', {
                params,
                body: {
                  version,
                  taxInvoiceNo: optional('taxInvoiceNo'),
                  notes: optional('notes'),
                },
              }),
            )
          }
        />
      )}
      <CommandButtons
        docNo={invoice.invoiceNo}
        commands={
          commands.includes('cancel')
            ? [
                {
                  label: 'Batalkan',
                  explanation: 'Jurnalnya dibalik hari ini, dan isinya bisa ditagih lagi.',
                  secondary: true,
                  note: { label: 'Alasan', required: true },
                  send: (reason: string) =>
                    outcomeOf(
                      browserApi.POST('/api/v1/customer-invoices/{id}/cancel', {
                        params,
                        body: { version, reason },
                      }),
                    ),
                },
              ]
            : []
        }
      />
    </>
  );
}
