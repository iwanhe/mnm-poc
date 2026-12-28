'use client';

import { CommandButtons } from '@/components/command-buttons';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { SalesOrder } from './types';

export function SalesOrderActions({ order }: { order: SalesOrder }) {
  const params = { path: { id: order.id } };
  const { version } = order;
  const commands = {
    cancel: {
      label: 'Batalkan',
      explanation: 'Qty-nya kembali bisa dipesan dari quotation atau agreement asalnya.',
      secondary: true,
      note: { label: 'Alasan', required: true },
      send: (reason: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/sales-orders/{id}/cancel', {
            params,
            body: { version, reason },
          }),
        ),
    },
    close: {
      label: 'Tutup sisa',
      explanation:
        'Sisanya tidak dikirim lagi. Hanya bisa bila masih di dalam toleransi kirim kurang.',
      secondary: true,
      send: () =>
        outcomeOf(
          browserApi.POST('/api/v1/sales-orders/{id}/close', { params, body: { version } }),
        ),
    },
    closeShort: {
      label: 'Minta tutup',
      explanation:
        'Kirimannya kurang dari toleransi, jadi penutupannya diputuskan Direktur. Selama menunggu, tidak ada kiriman atau Job baru.',
      secondary: true,
      note: { label: 'Alasan', required: true },
      send: (reason: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/sales-orders/{id}/close-short', {
            params,
            body: { version, reason },
          }),
        ),
    },
    withdrawClose: {
      label: 'Tarik permintaan tutup',
      explanation: 'Sales Order ini bisa dikirim lagi.',
      secondary: true,
      send: () =>
        outcomeOf(browserApi.POST('/api/v1/sales-orders/{id}/withdraw-close', { params })),
    },
    confirm: {
      label: 'Konfirmasi',
      explanation: 'Isinya tidak bisa diubah lagi, dan barangnya bisa mulai diproduksi.',
      send: () =>
        outcomeOf(
          browserApi.POST('/api/v1/sales-orders/{id}/confirm', { params, body: { version } }),
        ),
    },
  };
  return (
    <CommandButtons
      docNo={order.orderNo}
      commands={(['cancel', 'close', 'closeShort', 'withdrawClose', 'confirm'] as const)
        .filter((name) => order.commands.includes(name))
        .map((name) => commands[name])}
    />
  );
}
