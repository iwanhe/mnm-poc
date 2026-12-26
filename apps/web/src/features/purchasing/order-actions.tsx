'use client';

import { CommandButtons } from '@/components/command-buttons';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { Order } from './types';

export function OrderActions({ order }: { order: Order }) {
  const params = { path: { id: order.id } };
  const { version } = order;
  const commands = {
    cancel: {
      label: 'Batalkan',
      explanation: 'Barangnya kembali ke daftar kebutuhan dan bisa dipesan lagi.',
      secondary: true,
      note: { label: 'Alasan', required: true },
      send: (reason: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/purchase-orders/{id}/cancel', {
            params,
            body: { version, reason },
          }),
        ),
    },
    close: {
      label: 'Tutup sisa',
      explanation:
        'Yang belum diterima kembali ke daftar kebutuhan dan bisa dipesan ke vendor lain.',
      secondary: true,
      note: { label: 'Alasan', required: true },
      send: (reason: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/purchase-orders/{id}/close', {
            params,
            body: { version, reason },
          }),
        ),
    },
    withdraw: {
      label: 'Tarik',
      explanation: 'PO kembali menjadi draft dan bisa diubah lagi.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/purchase-orders/{id}/withdraw', { params })),
    },
    amend: {
      label: 'Buat perubahan',
      explanation:
        'PO kembali menjadi draft untuk diubah, lalu disetujui ulang. Isi yang sekarang tetap tersimpan di riwayat.',
      secondary: true,
      note: { label: 'Alasan perubahan', required: true },
      send: (reason: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/purchase-orders/{id}/amend', {
            params,
            body: { version, reason },
          }),
        ),
    },
    submit: {
      label: 'Ajukan',
      explanation: 'PO dikirim ke Finance, lalu ke Direktur bila nilainya di atas Rp50 juta.',
      send: () =>
        outcomeOf(
          browserApi.POST('/api/v1/purchase-orders/{id}/submit', { params, body: { version } }),
        ),
    },
  };
  return (
    <CommandButtons
      docNo={order.poNo}
      commands={(['cancel', 'close', 'withdraw', 'amend', 'submit'] as const)
        .filter((name) => order.commands.includes(name))
        .map((name) => commands[name])}
    />
  );
}
