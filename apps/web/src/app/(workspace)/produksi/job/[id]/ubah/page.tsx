import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { JobForm } from '@/features/production/job-form';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Ubah Job' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const job = await loadDocument(api.GET('/api/v1/jobs/{id}', { params: { path: { id } } }));
  if (!job.commands.includes('update')) redirect(`/produksi/job/${id}`);
  return (
    <>
      <PageHeader title={`Ubah Job ${job.jobNo}`} />
      <JobForm job={job} locations={[]} />
    </>
  );
}
