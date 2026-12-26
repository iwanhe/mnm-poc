'use client';

import { CommandButtons } from '@/components/command-buttons';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { ToolLoan } from './types';

export function ToolLoanActions({ loan }: { loan: ToolLoan }) {
  const params = { path: { id: loan.id } };
  const body = { version: loan.version };
  const commands = {
    withdraw: {
      label: 'Tarik',
      explanation: 'Peminjaman kembali menjadi draft dan bisa diubah lagi.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/tool-loans/{id}/withdraw', { params })),
    },
    cancel: {
      label: 'Batalkan',
      explanation: 'Peminjaman ini tidak jadi dipakai.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/tool-loans/{id}/cancel', { params, body })),
    },
    submit: {
      label: 'Ajukan',
      explanation: 'Peminjaman dikirim ke supervisor departemen. Isinya terkunci selama menunggu.',
      send: () => outcomeOf(browserApi.POST('/api/v1/tool-loans/{id}/submit', { params, body })),
    },
    lend: {
      label: 'Serahkan',
      explanation: 'Tools dicatat berada di departemen peminjam mulai hari ini.',
      send: () => outcomeOf(browserApi.POST('/api/v1/tool-loans/{id}/lend', { params, body })),
    },
    return: {
      label: 'Terima kembali',
      explanation:
        'Semua tools kembali ke lokasi asalnya. Yang hilang atau rusak dicatat setelahnya sebagai barang keluar.',
      note: { label: 'Catatan kondisi', required: false },
      send: (note: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/tool-loans/{id}/return', {
            params,
            body: { ...body, note: note || null },
          }),
        ),
    },
  };
  return (
    <CommandButtons
      docNo={loan.loanNo}
      commands={(['withdraw', 'cancel', 'submit', 'lend', 'return'] as const)
        .filter((name) => loan.commands.includes(name))
        .map((name) => commands[name])}
    />
  );
}
