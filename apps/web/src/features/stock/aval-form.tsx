'use client';

import { FormButton } from '@/components/form-button';
import type { Option } from '@/components/list-filter';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { onlyOption } from '@/lib/options';
import { placeOf } from './types';

export function AvalForm({ places }: { places: Option[] }) {
  return (
    <FormButton
      label="Konversi aval"
      variant="contained"
      title="Konversi waste menjadi aval"
      note="Dicatat hari ini dan tidak bisa diubah. Waste dan aval tidak punya nilai persediaan."
      fields={[
        {
          type: 'balance',
          name: 'sourceBalanceId',
          label: 'Waste',
          filter: { locationType: 'WASTE' },
        },
        {
          type: 'text',
          name: 'sourceQty',
          label: 'Qty waste',
          value: '',
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
          helperText: 'Dalam satuan stok waste',
        },
        { type: 'item', name: 'targetItemId', label: 'Item aval', stockable: true },
        {
          type: 'select',
          name: 'targetLocationId',
          label: 'Lokasi aval',
          value: onlyOption(places),
          options: places,
          required: true,
        },
        {
          type: 'text',
          name: 'weightKg',
          label: 'Berat timbang (KG)',
          value: '',
          maxLength: 20,
          required: true,
          inputMode: 'decimal',
        },
        {
          type: 'text',
          name: 'targetLotNo',
          label: 'Nomor lot aval',
          value: '',
          maxLength: 50,
          helperText: 'Wajib untuk item yang memakai lot',
        },
        {
          type: 'text',
          name: 'baNo',
          label: 'Nomor berita acara',
          value: '',
          maxLength: 50,
          required: true,
        },
      ]}
      save={async ({ text, optional, decimal, idempotencyKey }) => {
        const target = placeOf(text('targetLocationId'));
        return outcomeOf(
          browserApi.POST('/api/v1/aval-conversions', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: {
              sourceBalanceId: text('sourceBalanceId'),
              sourceQty: decimal('sourceQty'),
              targetItemId: text('targetItemId'),
              targetLocationId: target.locationId,
              targetBinId: target.binId,
              targetLotNo: optional('targetLotNo'),
              weightKg: decimal('weightKg'),
              baNo: text('baNo'),
            },
          }),
        );
      }}
    />
  );
}
