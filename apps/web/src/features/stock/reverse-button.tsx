'use client';

import Button from '@mui/material/Button';
import { useState } from 'react';
import { ConfirmCommandDialog } from '@/components/confirm-command-dialog';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';

export function ReverseButton({ id, txnNo }: { id: string; txnNo: string }) {
  const [open, setOpen] = useState(false);
  const [key] = useState(() => crypto.randomUUID());
  return (
    <>
      <Button size="small" aria-label={`Balik ${txnNo}`} onClick={() => setOpen(true)}>
        Balik
      </Button>
      {open && (
        <ConfirmCommandDialog
          title={`Balik ${txnNo}?`}
          explanation="Transaksi balik dengan jumlah yang sama dicatat hari ini. Transaksi asalnya tetap ada di riwayat."
          confirmLabel="Balik"
          note={{ label: 'Alasan', required: true }}
          send={(reason) =>
            outcomeOf(
              browserApi.POST('/api/v1/stock-transactions/{id}/reverse', {
                params: { path: { id }, header: { 'Idempotency-Key': key } },
                body: { reason },
              }),
            )
          }
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
