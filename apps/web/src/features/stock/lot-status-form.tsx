'use client';

import Button from '@mui/material/Button';
import { useState } from 'react';
import { FormDrawer } from '@/components/form-drawer';
import { optionsOf } from '@/features/master-data/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { type Lot, LOT_QUALITY, type LotQualityStatus } from './types';

export function LotStatusForm({ lot }: { lot: Lot }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="contained" onClick={() => setOpen(true)}>
        Ubah status
      </Button>
      {open && (
        <FormDrawer
          title={`Status mutu lot ${lot.lotNo}`}
          note="Hanya lot yang lolos yang boleh dipakai. Lot lain hanya bisa dipindah ke lokasi penahanan."
          fields={[
            {
              type: 'select',
              name: 'status',
              label: 'Status baru',
              value: '',
              options: optionsOf(LOT_QUALITY).filter(({ value }) => value !== lot.qualityStatus),
              required: true,
            },
            {
              type: 'text',
              name: 'note',
              label: 'Catatan hasil uji',
              value: '',
              maxLength: 500,
              multiline: true,
            },
          ]}
          save={({ text, optional }) =>
            outcomeOf(
              browserApi.POST('/api/v1/lots/{id}/status', {
                params: { path: { id: lot.id } },
                body: {
                  version: lot.version,
                  status: text('status') as LotQualityStatus,
                  note: optional('note'),
                },
              }),
            )
          }
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
