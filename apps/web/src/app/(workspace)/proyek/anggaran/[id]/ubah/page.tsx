import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { BudgetForm } from '@/features/projects/budget-form';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Ubah anggaran' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const budget = await loadDocument(
    api.GET('/api/v1/project-budgets/{id}', { params: { path: { id } } }),
  );
  if (!budget.commands.includes('update')) redirect(`/proyek/anggaran/${id}`);
  const project = await loadDocument(
    api.GET('/api/v1/projects/{id}', { params: { path: { id: budget.project.id } } }),
  );
  return (
    <>
      <PageHeader title={`Anggaran ${budget.project.docNo} v${budget.versionNo}`} />
      <BudgetForm
        budget={budget}
        wbs={project.wbs
          .filter(({ leaf }) => leaf)
          .map((row) => ({ value: row.id, label: `${row.code} ${row.name}` }))}
      />
    </>
  );
}
