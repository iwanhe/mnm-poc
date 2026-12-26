'use client';

import { CommandButtons } from '@/components/command-buttons';
import { MasterFormButton } from '@/features/master-data/master-form-button';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatMonth } from '@/lib/format';
import type { FiscalPeriod } from './types';

export function PeriodActions({ period }: { period: FiscalPeriod }) {
  const params = { path: { id: period.id } };
  return (
    <CommandButtons
      docNo={formatMonth(period.month)}
      commands={[
        ...(period.canClose
          ? [
              {
                label: 'Tutup',
                explanation:
                  'Transaksi dan jurnal bertanggal di bulan ini akan ditolak, untuk semua BU.',
                send: () =>
                  outcomeOf(browserApi.POST('/api/v1/fiscal-periods/{id}/close', { params })),
              },
            ]
          : []),
        ...(period.canReopen
          ? [
              {
                label: 'Buka lagi',
                explanation: 'Transaksi bertanggal di bulan ini bisa dicatat lagi.',
                secondary: true,
                note: { label: 'Alasan', required: true },
                send: (reason: string) =>
                  outcomeOf(
                    browserApi.POST('/api/v1/fiscal-periods/{id}/reopen', {
                      params,
                      body: { reason },
                    }),
                  ),
              },
            ]
          : []),
      ]}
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
