'use client';

import type { Option } from '@/components/list-filter';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { onlyOption } from '@/lib/options';
import { codeField, MasterFormButton } from './master-form-button';

interface Props {
  locations: Option[];
  /** Lokasi yang sedang disaring. */
  locationId: string;
}

export function BinForm({ locations, locationId }: Props) {
  return (
    <MasterFormButton
      noun="bin"
      fields={[
        codeField(undefined, 30),
        {
          type: 'select',
          name: 'locationId',
          label: 'Lokasi',
          value: locationId || onlyOption(locations),
          options: locations,
          required: true,
          helperText: 'Hanya lokasi aktif yang memakai bin',
        },
      ]}
      save={({ text }) =>
        outcomeOf(
          browserApi.POST('/api/v1/bins', {
            body: { code: text('code'), locationId: text('locationId') },
          }),
        )
      }
    />
  );
}
