'use client';

import { CommandButtons } from '@/components/command-buttons';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { Job } from './types';

export function JobActions({ job }: { job: Job }) {
  const params = { path: { id: job.id } };
  const { version } = job;
  const commands = {
    withdraw: {
      label: 'Tarik',
      explanation: 'Job kembali menjadi draft dan bisa diubah lagi.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/jobs/{id}/withdraw', { params })),
    },
    cancel: {
      label: 'Batalkan',
      explanation: 'Job ini dan semua Job turunannya tidak jadi dikerjakan.',
      secondary: true,
      note: { label: 'Alasan', required: true },
      send: (reason: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/jobs/{id}/cancel', { params, body: { version, reason } }),
        ),
    },
    submit: {
      label: 'Ajukan',
      explanation: 'Kebutuhannya dihitung ulang, lalu dikirim ke Manajer Produksi.',
      send: () =>
        outcomeOf(browserApi.POST('/api/v1/jobs/{id}/submit', { params, body: { version } })),
    },
  };
  return (
    <CommandButtons
      docNo={job.jobNo}
      commands={(['withdraw', 'cancel', 'submit'] as const)
        .filter((name) => job.commands.includes(name))
        .map((name) => commands[name])}
    />
  );
}
