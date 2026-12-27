import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { ProjectForm } from '@/features/projects/project-form';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Ubah proyek' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const project = await loadDocument(
    api.GET('/api/v1/projects/{id}', { params: { path: { id } } }),
  );
  if (!project.commands.includes('update')) redirect(`/proyek/${id}`);
  return (
    <>
      <PageHeader title={`Ubah ${project.projectNo}`} />
      <ProjectForm project={project} quotations={[]} />
    </>
  );
}
