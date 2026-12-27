'use client';

import { DocumentForm } from '@/components/document-form';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal, formatRupiah } from '@/lib/format';
import type { ProjectForecast } from './types';

interface Props {
  projectId: string;
  version: number;
  lines: ProjectForecast['lines'];
}

export function EstimateForm({ projectId, version, lines }: Props) {
  const path = `/proyek/${projectId}`;
  return (
    <DocumentForm
      fields={[]}
      fixedLines
      lines={lines}
      lineFields={(line) => [
        { type: 'hidden', name: 'wbsId', label: '', value: line?.wbsId ?? '' },
        {
          type: 'fixed',
          name: 'work',
          label: 'Pekerjaan',
          value: `${line?.code} ${line?.name}`,
          helperText: `Anggaran ${formatRupiah(line?.budget ?? '0')}, aktual ${formatRupiah(line?.actual ?? '0')}, sudah dipesan atau direncanakan ${formatRupiah(line?.committed ?? '0')}`,
          wide: true,
        },
        {
          type: 'text',
          name: 'remaining',
          label: 'Perkiraan sisa (Rupiah)',
          value: formatDecimal(line?.remaining ?? '0'),
          maxLength: 24,
          required: true,
          inputMode: 'decimal',
        },
      ]}
      save={async (_, rows) =>
        outcomeOf(
          browserApi.PUT('/api/v1/projects/{id}/estimate', {
            params: { path: { id: projectId } },
            body: {
              version,
              lines: rows.map((row) => ({
                wbsId: row.text('wbsId'),
                remaining: row.decimal('remaining'),
              })),
            },
          }),
        )
      }
      nextPath={() => path}
      cancelPath={path}
    />
  );
}
