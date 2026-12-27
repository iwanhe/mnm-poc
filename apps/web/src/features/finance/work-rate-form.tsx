'use client';

import type { Option } from '@/components/list-filter';
import { MasterFormButton } from '@/features/master-data/master-form-button';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';

export function WorkRateForm({ workCenters, today }: { workCenters: Option[]; today: string }) {
  const amount = (name: string, label: string) => ({
    type: 'text' as const,
    name,
    label,
    value: '',
    maxLength: 20,
    required: true,
    inputMode: 'decimal' as const,
  });
  return (
    <MasterFormButton
      noun="tarif"
      fields={[
        {
          type: 'select',
          name: 'workCenterId',
          label: 'Mesin',
          value: '',
          options: workCenters,
          required: true,
        },
        {
          type: 'date',
          name: 'validFrom',
          label: 'Berlaku mulai',
          value: today,
          required: true,
          helperText: 'Tarif lama tetap tersimpan. Untuk tanggal yang sama, yang terakhir berlaku.',
        },
        amount('machineRate', 'Mesin, Rupiah per jam mesin'),
        amount('labourRate', 'Tenaga kerja, Rupiah per jam orang'),
        amount('overheadRate', 'Overhead, Rupiah per jam mesin'),
      ]}
      save={({ text, decimal }) =>
        outcomeOf(
          browserApi.POST('/api/v1/work-rates', {
            body: {
              workCenterId: text('workCenterId'),
              validFrom: text('validFrom'),
              machineRate: decimal('machineRate'),
              labourRate: decimal('labourRate'),
              overheadRate: decimal('overheadRate'),
            },
          }),
        )
      }
    />
  );
}
