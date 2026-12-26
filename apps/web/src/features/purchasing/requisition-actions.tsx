'use client';

import { CommandButtons } from '@/components/command-buttons';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { Requisition } from './types';

export function RequisitionActions({ requisition }: { requisition: Requisition }) {
  const params = { path: { id: requisition.id } };
  const body = { version: requisition.version };
  const commands = {
    withdraw: {
      label: 'Tarik',
      explanation: 'PR kembali menjadi draft dan bisa diubah lagi.',
      secondary: true,
      send: () =>
        outcomeOf(browserApi.POST('/api/v1/purchase-requisitions/{id}/withdraw', { params })),
    },
    close: {
      label: 'Tutup sisa',
      explanation: 'Barang yang belum masuk PO tidak jadi dibeli.',
      secondary: true,
      send: () =>
        outcomeOf(browserApi.POST('/api/v1/purchase-requisitions/{id}/close', { params, body })),
    },
    submit: {
      label: 'Ajukan',
      explanation:
        'PR dikirim ke supervisor departemen, lalu ke Direktur bila nilainya di atas Rp50 juta.',
      send: () =>
        outcomeOf(browserApi.POST('/api/v1/purchase-requisitions/{id}/submit', { params, body })),
    },
  };
  return (
    <CommandButtons
      docNo={requisition.prNo}
      commands={(['withdraw', 'close', 'submit'] as const)
        .filter((name) => requisition.commands.includes(name))
        .map((name) => commands[name])}
    />
  );
}
