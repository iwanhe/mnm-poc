'use client';

import { CommandButtons } from '@/components/command-buttons';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { TransferDetail } from './transfer-types';

const COMMANDS = {
  receive: {
    label: 'Terima',
    explanation: 'Pastikan jumlah fisiknya cocok. Stoknya masuk ke lokasi tujuan.',
    path: '/api/v1/stock-transfers/{id}/receive',
  },
  post: {
    label: 'Pindahkan',
    explanation: 'Stok langsung berpindah, dan transfer ini tidak bisa diubah lagi.',
    path: '/api/v1/stock-transfers/{id}/post',
  },
  reserve: {
    label: 'Pesan stok',
    explanation: 'Stoknya ditahan untuk transfer ini, sehingga tidak bisa dipakai dokumen lain.',
    path: '/api/v1/stock-transfers/{id}/reserve',
    secondary: true,
  },
  cancel: {
    label: 'Batalkan',
    explanation: 'Transfer ini tidak bisa dipakai lagi. Stok yang dipesan dilepas.',
    path: '/api/v1/stock-transfers/{id}/cancel',
    secondary: true,
  },
} as const;

const ORDER = ['cancel', 'reserve', 'post', 'receive'] as const;

export function TransferActions({ transfer }: { transfer: TransferDetail }) {
  return (
    <CommandButtons
      docNo={transfer.transferNo}
      commands={ORDER.filter((name) => transfer.commands.includes(name)).map((name) => {
        const { path, ...command } = COMMANDS[name];
        return {
          ...command,
          send: () =>
            outcomeOf(
              browserApi.POST(path, {
                params: { path: { id: transfer.id } },
                body: { version: transfer.version },
              }),
            ),
        };
      })}
    />
  );
}
