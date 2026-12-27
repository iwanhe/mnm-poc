'use client';

import { FormButton } from '@/components/form-button';
import type { Option } from '@/components/list-filter';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';

export function StandardCostForm(props: { businessUnits: Option[]; year: string }) {
  const { businessUnits, year } = props;
  const next = String(Number(year) + 1);
  return (
    <FormButton
      label="Hitung"
      variant="contained"
      title="Hitung biaya standar"
      note="Produk yang sudah punya standar lengkap di tahun itu tidak berubah."
      fields={[
        {
          type: 'select',
          name: 'businessUnitId',
          label: 'Business Unit',
          value: businessUnits.length === 1 ? businessUnits[0]!.value : '',
          options: businessUnits,
          required: true,
        },
        {
          type: 'select',
          name: 'year',
          label: 'Tahun',
          value: year,
          options: [year, next].map((value) => ({ value, label: value })),
          required: true,
        },
      ]}
      save={async ({ text }) =>
        outcomeOf(
          browserApi.POST('/api/v1/standard-costs', {
            body: { businessUnitId: text('businessUnitId'), year: Number(text('year')) },
          }),
        )
      }
    />
  );
}
