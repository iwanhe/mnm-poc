'use client';

import { CommandButtons } from '@/components/command-buttons';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { Quotation } from './types';

export function QuotationActions({ quotation }: { quotation: Quotation }) {
  const params = { path: { id: quotation.id } };
  const { version } = quotation;
  const body = { version };
  const commands = {
    withdraw: {
      label: 'Tarik',
      explanation: 'Quotation kembali menjadi draft dan bisa diubah lagi.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/quotations/{id}/withdraw', { params })),
    },
    cancel: {
      label: 'Batalkan',
      explanation: 'Quotation ini tidak bisa dipakai lagi. Inquiry-nya tetap terbuka.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/quotations/{id}/cancel', { params, body })),
    },
    decline: {
      label: 'Customer menolak',
      explanation: 'Catat alasan customer. Anda bisa membuat quotation baru dari inquiry-nya.',
      secondary: true,
      note: { label: 'Alasan customer', required: true },
      send: (response: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/quotations/{id}/decline', {
            params,
            body: { version, response },
          }),
        ),
    },
    accept: {
      label: 'Customer menerima',
      explanation: 'Quotation ini menjadi dasar Sales Order.',
      note: { label: 'Bukti, misalnya tanggal email', required: true },
      send: (response: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/quotations/{id}/accept', {
            params,
            body: { version, response },
          }),
        ),
    },
    submit: {
      label: 'Ajukan',
      explanation: 'Dikirim ke Direktur. Setelah disetujui, harganya tidak bisa diubah.',
      send: () => outcomeOf(browserApi.POST('/api/v1/quotations/{id}/submit', { params, body })),
    },
  };
  return (
    <CommandButtons
      docNo={quotation.quotationNo}
      commands={(['withdraw', 'cancel', 'decline', 'accept', 'submit'] as const)
        .filter((name) => quotation.commands.includes(name))
        .map((name) => commands[name])}
    />
  );
}
