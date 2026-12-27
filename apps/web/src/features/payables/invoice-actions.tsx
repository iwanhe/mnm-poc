'use client';

import { CommandButtons } from '@/components/command-buttons';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { VendorInvoice } from './types';

export function InvoiceActions({ invoice }: { invoice: VendorInvoice }) {
  const params = { path: { id: invoice.id } };
  const { version, kind } = invoice;
  const commands = {
    withdraw: {
      label: 'Tarik',
      explanation: 'Faktur kembali menjadi draft dan bisa diubah lagi.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/vendor-invoices/{id}/withdraw', { params })),
    },
    cancel: {
      label: 'Batalkan',
      explanation:
        invoice.status === 'POSTED'
          ? 'Jurnalnya dibalik hari ini, dan penerimaannya bisa difaktur lagi.'
          : 'Faktur ini tidak dipakai lagi.',
      secondary: true,
      note: { label: 'Alasan', required: true },
      send: (reason: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/vendor-invoices/{id}/cancel', {
            params,
            body: { version, reason },
          }),
        ),
    },
    submit: {
      label: kind === 'ORDER' ? 'Cocokkan dan bukukan' : 'Ajukan',
      explanation:
        kind === 'ORDER'
          ? 'Bila harga dan qty-nya cocok dengan PO dan penerimaan, faktur langsung menjadi utang. Bila harganya berbeda, faktur menunggu keputusan Finance lain.'
          : 'Dikirim ke Finance lain. Di atas Rp50 juta juga ke Direktur.',
      send: () =>
        outcomeOf(
          browserApi.POST('/api/v1/vendor-invoices/{id}/submit', { params, body: { version } }),
        ),
    },
  };
  return (
    <CommandButtons
      docNo={invoice.invoiceNo}
      commands={(['withdraw', 'cancel', 'submit'] as const)
        .filter((name) => invoice.commands.includes(name))
        .map((name) => commands[name])}
    />
  );
}
