'use client';

import Button from '@mui/material/Button';
import { useState } from 'react';
import { ConfirmCommandDialog } from '@/components/confirm-command-dialog';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';

type Request = { params: { path: { id: string } }; body: { version: number; active: boolean } };

const SEND = {
  'business-units': (r: Request) => browserApi.PUT('/api/v1/business-units/{id}/active', r),
  departments: (r: Request) => browserApi.PUT('/api/v1/departments/{id}/active', r),
  warehouses: (r: Request) => browserApi.PUT('/api/v1/warehouses/{id}/active', r),
  locations: (r: Request) => browserApi.PUT('/api/v1/locations/{id}/active', r),
  bins: (r: Request) => browserApi.PUT('/api/v1/bins/{id}/active', r),
};

interface Props {
  resource: keyof typeof SEND;
  record: { id: string; code: string; version: number; active: boolean };
}

export function ActiveToggle({ resource, record }: Props) {
  const [open, setOpen] = useState(false);
  const { id, code, version, active } = record;
  const label = active ? 'Nonaktifkan' : 'Aktifkan';

  return (
    <>
      <Button size="small" aria-label={`${label} ${code}`} onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open && (
        <ConfirmCommandDialog
          title={`${label} ${code}?`}
          explanation={
            active
              ? 'Data ini tidak bisa dipilih lagi di transaksi baru. Riwayatnya tetap ada.'
              : 'Data ini bisa dipilih lagi di transaksi baru.'
          }
          confirmLabel={label}
          send={() =>
            outcomeOf(
              SEND[resource]({ params: { path: { id } }, body: { version, active: !active } }),
            )
          }
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
