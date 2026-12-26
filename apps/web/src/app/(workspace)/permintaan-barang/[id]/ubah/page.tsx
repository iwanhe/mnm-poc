import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { IssueRequestForm } from '@/features/requests/issue-request-form';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Ubah permintaan barang' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const request = await loadDocument(
    api.GET('/api/v1/issue-requests/{id}', { params: { path: { id } } }),
  );
  if (!request.commands.includes('update')) redirect(`/permintaan-barang/${id}`);
  const [departments, warehouses] = await Promise.all([
    loadOptions.myDepartments(api),
    loadOptions.warehouses(api),
  ]);
  return (
    <>
      <PageHeader title={`Ubah ${request.requestNo}`} />
      <IssueRequestForm request={request} departments={departments} warehouses={warehouses} />
    </>
  );
}
