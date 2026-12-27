'use client';

import { CommandButtons } from '@/components/command-buttons';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { ProjectBudget } from './types';

export function BudgetActions({ budget }: { budget: ProjectBudget }) {
  const params = { path: { id: budget.id } };
  const { version } = budget;
  const commands = {
    withdraw: {
      label: 'Tarik',
      explanation: 'Versi ini kembali menjadi draft dan bisa diubah lagi.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/project-budgets/{id}/withdraw', { params })),
    },
    submit: {
      label: 'Ajukan',
      explanation:
        'Dikirim ke Manajer Engineering, lalu Direktur. Setelah disetujui, versi lama tidak berlaku lagi.',
      send: () =>
        outcomeOf(
          browserApi.POST('/api/v1/project-budgets/{id}/submit', { params, body: { version } }),
        ),
    },
  };
  return (
    <CommandButtons
      docNo={`anggaran ${budget.project.docNo} v${budget.versionNo}`}
      commands={(['withdraw', 'submit'] as const)
        .filter((name) => budget.commands.includes(name))
        .map((name) => commands[name])}
    />
  );
}
