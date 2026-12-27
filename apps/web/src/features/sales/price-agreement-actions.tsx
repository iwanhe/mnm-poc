'use client';

import { CommandButtons } from '@/components/command-buttons';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { PriceAgreement } from './types';

export function PriceAgreementActions({ record }: { record: PriceAgreement }) {
  const params = { path: { id: record.id } };
  const body = { version: record.version };
  const commands = {
    withdraw: {
      label: 'Tarik',
      explanation: 'Harga ini kembali menjadi draft dan bisa diubah lagi.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/price-agreements/{id}/withdraw', { params })),
    },
    close: {
      label: 'Tutup',
      explanation: 'Harga ini tidak bisa dipakai Sales Order baru. Sales Order lama tidak berubah.',
      secondary: true,
      send: () =>
        outcomeOf(browserApi.POST('/api/v1/price-agreements/{id}/close', { params, body })),
    },
    submit: {
      label: 'Ajukan',
      explanation: 'Dikirim ke Direktur. Harga berlaku setelah disetujui.',
      send: () =>
        outcomeOf(browserApi.POST('/api/v1/price-agreements/{id}/submit', { params, body })),
    },
  };
  return (
    <CommandButtons
      docNo={record.docNo}
      commands={(['withdraw', 'close', 'submit'] as const)
        .filter((name) => record.commands.includes(name))
        .map((name) => commands[name])}
    />
  );
}
