import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { WorkOrderForm } from '@/features/projects/work-order-form';
import { loadOptions } from '@/lib/load-options';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Ubah Work Order' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const order = await loadDocument(
    api.GET('/api/v1/work-orders/{id}', { params: { path: { id } } }),
  );
  if (!order.commands.includes('update')) redirect(`/proyek/work-order/${id}`);
  const project = await loadDocument(
    api.GET('/api/v1/projects/{id}', { params: { path: { id: order.wbs.projectId } } }),
  );
  const workCenters = await loadOptions.workCenters(api, project.businessUnit.id);
  return (
    <>
      <PageHeader title={`Ubah ${order.woNo}`} />
      <WorkOrderForm order={order} works={[]} workCenters={workCenters} />
    </>
  );
}
