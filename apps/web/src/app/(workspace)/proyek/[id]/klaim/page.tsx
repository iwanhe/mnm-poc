import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { ClaimForm } from '@/features/projects/claim-form';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Klaim progres baru' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const path = { params: { path: { id } } };
  const [project, progress] = await Promise.all([
    loadDocument(api.GET('/api/v1/projects/{id}', path)),
    loadDocument(api.GET('/api/v1/projects/{id}/progress', path)),
  ]);
  if (!progress.canClaim) redirect(`/proyek/${id}`);
  return (
    <>
      <PageHeader title={`Klaim progres ${project.projectNo}`} />
      <ClaimForm projectId={id} lines={progress.lines} />
    </>
  );
}
