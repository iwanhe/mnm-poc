'use client';

import { DocumentForm } from '@/components/document-form';
import type { Option } from '@/components/list-filter';
import { optionsOf } from '@/features/master-data/types';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal } from '@/lib/format';
import { PROJECT_COST_TYPES, type ProjectBudget, type ProjectCostType } from './types';

export function BudgetForm({ budget, wbs }: { budget: ProjectBudget; wbs: Option[] }) {
  const path = `/proyek/anggaran/${budget.id}`;
  const kept = budget.lines.filter(({ amount }) => Number(amount) > 0);
  return (
    <DocumentForm
      fields={[
        {
          type: 'text',
          name: 'reason',
          label: 'Keterangan atau alasan revisi',
          value: budget.reason,
          maxLength: 500,
          required: true,
          wide: true,
        },
      ]}
      lines={kept.length > 0 ? kept : undefined}
      lineFields={(line) => [
        {
          type: 'select',
          name: 'wbsId',
          label: 'Pekerjaan',
          value: line?.wbsId ?? '',
          options: wbs,
          required: true,
        },
        {
          type: 'select',
          name: 'costType',
          label: 'Jenis biaya',
          value: line?.costType ?? 'MATERIAL',
          options: optionsOf(PROJECT_COST_TYPES),
          required: true,
        },
        {
          type: 'text',
          name: 'amount',
          label: 'Anggaran (Rupiah)',
          value: line ? formatDecimal(line.amount) : '',
          maxLength: 24,
          required: true,
          inputMode: 'decimal',
          ...(line?.current && { helperText: `Sekarang ${formatDecimal(line.current)}` }),
        },
      ]}
      save={async ({ text }, lines) =>
        outcomeOf(
          browserApi.PUT('/api/v1/project-budgets/{id}', {
            params: { path: { id: budget.id } },
            body: {
              version: budget.version,
              reason: text('reason'),
              lines: lines.map((line) => ({
                wbsId: line.text('wbsId'),
                costType: line.text('costType') as ProjectCostType,
                amount: line.decimal('amount'),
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
