'use client';

import Button from '@mui/material/Button';
import { useState } from 'react';
import { ConfirmCommandDialog } from '@/components/confirm-command-dialog';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';

export function RevokeDelegationButton({ id, delegate }: { id: string; delegate: string }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button size="small" aria-label={`Cabut ${delegate}`} onClick={() => setOpen(true)}>
        Cabut
      </Button>
      {open && (
        <ConfirmCommandDialog
          title={`Cabut ${delegate} sebagai pengganti?`}
          explanation="Ia langsung tidak bisa lagi memutuskan atas nama Anda. Keputusan yang sudah diambil tetap berlaku."
          confirmLabel="Cabut"
          send={() =>
            outcomeOf(
              browserApi.POST('/api/v1/approvals/delegations/{id}/revoke', {
                params: { path: { id } },
              }),
            )
          }
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
