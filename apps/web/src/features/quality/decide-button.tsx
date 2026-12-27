'use client';

import { FormButton } from '@/components/form-button';
import { optionsOf } from '@/features/master-data/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { type Decision, DECISIONS, type LotInspections } from './types';

export function DecideButton({
  inspection,
}: {
  inspection: LotInspections['inspections'][number];
}) {
  return (
    <FormButton
      label="Putuskan"
      variant="contained"
      title={`Keputusan ${inspection.inspectionNo}`}
      note={
        inspection.passed
          ? 'Uji ulang ini memenuhi semua batas. Lot tetap ditahan karena pernah gagal.'
          : 'Ada hasil yang tidak memenuhi batas. Lot ditahan sampai Anda memutuskan.'
      }
      fields={[
        {
          type: 'select',
          name: 'decision',
          label: 'Keputusan',
          value: '',
          options: optionsOf(DECISIONS),
          required: true,
        },
        {
          type: 'text',
          name: 'note',
          label: 'Catatan',
          value: '',
          maxLength: 500,
          multiline: true,
          helperText: 'Wajib bila lot yang tidak memenuhi batas diloloskan',
        },
      ]}
      save={async ({ text, optional }) =>
        outcomeOf(
          browserApi.POST('/api/v1/inspections/{id}/decide', {
            params: { path: { id: inspection.id } },
            body: {
              version: inspection.version,
              decision: text('decision') as Decision,
              note: optional('note'),
            },
          }),
        )
      }
    />
  );
}
