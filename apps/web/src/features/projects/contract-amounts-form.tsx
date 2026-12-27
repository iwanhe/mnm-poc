'use client';

import { DocumentForm } from '@/components/document-form';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal } from '@/lib/format';
import type { ProjectProgress } from './types';

interface Props {
  projectId: string;
  version: number;
  lines: ProjectProgress['lines'];
}

export function ContractAmountsForm({ projectId, version, lines }: Props) {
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
          wide: true,
        },
        {
          type: 'text',
          name: 'amount',
          label: 'Nilai kontrak (Rupiah)',
          value: line && Number(line.contractAmount) > 0 ? formatDecimal(line.contractAmount) : '',
          maxLength: 24,
          inputMode: 'decimal',
          helperText: 'Kosongkan bila tidak ditagih tersendiri',
        },
      ]}
      save={async (_, rows) =>
        outcomeOf(
          browserApi.PUT('/api/v1/projects/{id}/contract-amounts', {
            params: { path: { id: projectId } },
            body: {
              version,
              lines: rows.map((row) => ({
                wbsId: row.text('wbsId'),
                amount: row.optionalDecimal('amount') ?? '0',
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
