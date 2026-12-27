'use client';

import { CommandButtons } from '@/components/command-buttons';
import { MasterFormButton } from '@/features/master-data/master-form-button';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatMonth } from '@/lib/format';
import type { PeriodClosing } from './types';

export function PeriodActions({ closing }: { closing: PeriodClosing }) {
  const params = { path: { id: closing.id } };
  const december = closing.month.slice(5, 7) === '12';
  const all = {
    close: {
      label: 'Tutup periode',
      explanation: `Transaksi dan jurnal bertanggal di bulan ini akan ditolak, untuk semua BU.${
        december ? ' Laba rugi setahun dipindah ke saldo laba.' : ''
      }`,
      send: () => outcomeOf(browserApi.POST('/api/v1/fiscal-periods/{id}/close', { params })),
    },
    reopen: {
      label: 'Minta dibuka lagi',
      explanation:
        'Diputuskan Direktur. Setelah disetujui, bulan ini bisa menerima transaksi lagi.',
      secondary: true,
      note: { label: 'Alasan', required: true },
      send: (reason: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/fiscal-periods/{id}/reopen', { params, body: { reason } }),
        ),
    },
    withdraw: {
      label: 'Tarik permintaan',
      explanation: 'Periodenya tetap tertutup.',
      secondary: true,
      send: () =>
        outcomeOf(browserApi.POST('/api/v1/fiscal-periods/{id}/withdraw-reopen', { params })),
    },
  };
  return (
    <CommandButtons
      docNo={formatMonth(closing.month)}
      commands={closing.commands.map((command) => all[command])}
    />
  );
}

export function FiscalYearForm({ next }: { next: number }) {
  return (
    <MasterFormButton
      noun="tahun"
      fields={[
        {
          type: 'text',
          name: 'year',
          label: 'Tahun',
          value: String(next),
          maxLength: 4,
          required: true,
          inputMode: 'numeric',
          helperText: 'Membuka 12 periode, Januari sampai Desember',
        },
      ]}
      save={({ text }) =>
        outcomeOf(
          browserApi.POST('/api/v1/fiscal-periods', { body: { year: Number(text('year')) } }),
        )
      }
    />
  );
}
