'use client';

import { CommandButtons } from '@/components/command-buttons';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';

export function MonthEndButton(props: { periodId: string; unit: { id: string; code: string } }) {
  const { periodId, unit } = props;
  return (
    <CommandButtons
      docNo={unit.code}
      commands={[
        {
          label: 'Bukukan',
          explanation:
            'Biaya yang belum terserap dibagi ke Job, proyek, dan HPP, lalu pendapatan proyek diakui. Bisa diulang bila ada transaksi susulan.',
          send: () =>
            outcomeOf(
              browserApi.POST('/api/v1/fiscal-periods/{id}/month-end', {
                params: { path: { id: periodId } },
                body: { businessUnitId: unit.id },
              }),
            ),
        },
      ]}
    />
  );
}
