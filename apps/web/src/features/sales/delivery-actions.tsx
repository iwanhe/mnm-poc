'use client';

import Button from '@mui/material/Button';
import { CommandButtons } from '@/components/command-buttons';
import { FormButton } from '@/components/form-button';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { today } from '@/lib/format';
import type { Delivery } from './types';

export function DeliveryActions({ delivery }: { delivery: Delivery }) {
  const { version, commands, deliveryNo } = delivery;
  const params = { path: { id: delivery.id } };
  return (
    <>
      {commands.includes('cancel') && (
        <CommandButtons
          docNo={deliveryNo}
          commands={[
            {
              label: 'Batalkan',
              explanation: 'Stok yang dipesan untuk surat jalan ini dilepas.',
              secondary: true,
              send: () =>
                outcomeOf(
                  browserApi.POST('/api/v1/deliveries/{id}/cancel', { params, body: { version } }),
                ),
            },
          ]}
        />
      )}
      {commands.includes('ship') && (
        <FormButton
          label="Berangkat"
          variant="contained"
          title={`Berangkatkan ${deliveryNo}`}
          note="Barangnya pindah ke lokasi dalam perjalanan. Setelah ini surat jalan tidak bisa dibatalkan."
          fields={[
            {
              type: 'date',
              name: 'shipDate',
              label: 'Tanggal berangkat',
              value: today(),
              required: true,
              max: today(),
            },
          ]}
          save={async ({ text }) =>
            outcomeOf(
              browserApi.POST('/api/v1/deliveries/{id}/ship', {
                params,
                body: { version, shipDate: text('shipDate') },
              }),
            )
          }
        />
      )}
    </>
  );
}

export function PrintButton() {
  return (
    <Button variant="contained" sx={{ displayPrint: 'none' }} onClick={() => window.print()}>
      Cetak
    </Button>
  );
}
