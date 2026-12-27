import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { BoqForm } from '@/features/projects/boq-form';
import { loadOptions } from '@/lib/load-options';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'BOQ' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const project = await loadDocument(
    api.GET('/api/v1/projects/{id}', { params: { path: { id } } }),
  );
  if (!project.commands.includes('plan')) redirect(`/proyek/${id}`);
  const uoms = await loadOptions.uoms(api);
  return (
    <>
      <PageHeader title={`BOQ ${project.projectNo}`} />
      <BoqForm project={project} uoms={uoms} />
    </>
  );
}
