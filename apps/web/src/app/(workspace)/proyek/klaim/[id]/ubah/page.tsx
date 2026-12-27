import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { ClaimForm } from '@/features/projects/claim-form';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Ubah klaim progres' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const claim = await loadDocument(
    api.GET('/api/v1/progress-claims/{id}', { params: { path: { id } } }),
  );
  if (!claim.commands.includes('update')) redirect(`/proyek/klaim/${id}`);
  const progress = await loadDocument(
    api.GET('/api/v1/projects/{id}/progress', { params: { path: { id: claim.project.id } } }),
  );
  return (
    <>
      <PageHeader title={`Ubah ${claim.claimNo}`} />
      <ClaimForm projectId={claim.project.id} lines={progress.lines} claim={claim} />
    </>
  );
}
