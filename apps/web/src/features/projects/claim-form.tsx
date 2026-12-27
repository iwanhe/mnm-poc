'use client';

import { DocumentForm } from '@/components/document-form';
import type { Created } from '@/features/requests/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal, formatRupiah, today } from '@/lib/format';
import type { ProgressClaim, ProjectProgress } from './types';

interface Props {
  projectId: string;
  lines: ProjectProgress['lines'];
  claim?: ProgressClaim;
}

export function ClaimForm({ projectId, lines, claim }: Props) {
  return (
    <DocumentForm
      fields={[
        {
          type: 'date',
          name: 'claimDate',
          label: 'Progres per tanggal',
          value: claim?.claimDate ?? today(),
          required: true,
          max: today(),
        },
        {
          type: 'text',
          name: 'description',
          label: 'Uraian',
          value: claim?.description ?? '',
          maxLength: 500,
          required: true,
          wide: true,
        },
        {
          type: 'text',
          name: 'correctionReason',
          label: 'Alasan koreksi',
          value: claim?.correctionReason ?? '',
          maxLength: 500,
          wide: true,
          helperText: 'Hanya bila ada progres yang turun. Klaimnya juga perlu disetujui Direktur.',
        },
      ]}
      fixedLines
      lines={lines.filter((line) => Number(line.contractAmount) > 0)}
      lineFields={(line) => {
        const claimed = claim?.lines.find(({ wbsId }) => wbsId === line?.wbsId);
        return [
          { type: 'hidden', name: 'wbsId', label: '', value: line?.wbsId ?? '' },
          {
            type: 'fixed',
            name: 'work',
            label: 'Pekerjaan',
            value: `${line?.code} ${line?.name}`,
            helperText: `Nilai kontrak ${formatRupiah(line?.contractAmount ?? '0')}`,
            wide: true,
          },
          {
            type: 'text',
            name: 'pct',
            label: 'Selesai sampai sekarang (%)',
            value: formatDecimal(claimed?.pct ?? line?.pct ?? '0'),
            maxLength: 6,
            required: true,
            inputMode: 'decimal',
            helperText: `Sudah disetujui ${formatDecimal(line?.pct ?? '0')}%`,
          },
        ];
      }}
      save={async ({ text, optional, idempotencyKey }, rows) => {
        const body = {
          claimDate: text('claimDate'),
          description: text('description'),
          correctionReason: optional('correctionReason'),
          lines: rows.map((row) => ({ wbsId: row.text('wbsId'), pct: row.decimal('pct') })),
        };
        return claim
          ? outcomeOf(
              browserApi.PUT('/api/v1/progress-claims/{id}', {
                params: { path: { id: claim.id } },
                body: { ...body, version: claim.version },
              }),
            )
          : outcomeOf(
              browserApi.POST('/api/v1/projects/{id}/progress-claims', {
                params: { path: { id: projectId }, header: { 'Idempotency-Key': idempotencyKey } },
                body,
              }),
            );
      }}
      nextPath={(data) => `/proyek/klaim/${claim?.id ?? (data as Created).id}`}
      cancelPath={claim ? `/proyek/klaim/${claim.id}` : `/proyek/${projectId}`}
    />
  );
}
