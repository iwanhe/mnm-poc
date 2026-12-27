'use client';

import { CommandButtons } from '@/components/command-buttons';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { ManualJournal } from './types';

export function ManualJournalActions({ journal }: { journal: ManualJournal }) {
  const params = { path: { id: journal.id } };
  const { version, commands, status } = journal;
  const all = {
    submit: {
      label: 'Ajukan',
      explanation: 'Dikirim ke Finance lain. Di atas Rp50 juta juga ke Direktur.',
      send: () =>
        outcomeOf(
          browserApi.POST('/api/v1/manual-journals/{id}/submit', { params, body: { version } }),
        ),
    },
    withdraw: {
      label: 'Tarik',
      explanation: 'Kembali menjadi draft, dan bisa diubah lagi.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/manual-journals/{id}/withdraw', { params })),
    },
    cancel: {
      label: 'Batalkan',
      explanation:
        status === 'POSTED'
          ? 'Jurnalnya dibalik dengan tanggal hari ini.'
          : 'Jurnal ini tidak dipakai lagi.',
      secondary: true,
      note: { label: 'Alasan', required: true },
      send: (reason: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/manual-journals/{id}/cancel', {
            params,
            body: { version, reason },
          }),
        ),
    },
  };
  return (
    <CommandButtons
      docNo={journal.documentNo}
      commands={commands.flatMap((command) => (command === 'update' ? [] : [all[command]]))}
    />
  );
}
