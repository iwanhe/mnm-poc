'use client';

import { CommandButtons } from '@/components/command-buttons';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { JobCost } from './types';

export function JobCostActions(props: { job: { id: string; docNo: string }; cost: JobCost }) {
  const { job, cost } = props;
  const { version } = cost;
  const params = { path: { id: job.id } };
  const commands = {
    close: {
      label: 'Tutup Job',
      explanation:
        'Selisih biaya aktual dan estimasi dibagi ke stok yang tersisa, Job pemakai, dan harga pokok penjualan. Setelah ini, biaya tidak bisa dicatat lagi.',
      send: () =>
        outcomeOf(browserApi.POST('/api/v1/jobs/{id}/close', { params, body: { version } })),
    },
    reopen: {
      label: 'Ajukan buka kembali',
      explanation:
        'Direktur harus menyetujui. Jurnal penutupannya dibalik, dan Job kembali selesai.',
      secondary: true,
      note: { label: 'Alasan', required: true },
      send: (reason: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/jobs/{id}/reopen', { params, body: { version, reason } }),
        ),
    },
    withdraw: {
      label: 'Tarik pengajuan',
      explanation: 'Job tetap ditutup.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/jobs/{id}/reopen/withdraw', { params })),
    },
  };
  return (
    <CommandButtons docNo={job.docNo} commands={cost.commands.map((name) => commands[name])} />
  );
}
