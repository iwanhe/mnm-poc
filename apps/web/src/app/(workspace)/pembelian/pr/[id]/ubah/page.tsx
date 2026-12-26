import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { RequisitionForm } from '@/features/purchasing/requisition-form';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Ubah Purchase Requisition' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const requisition = await loadDocument(
    api.GET('/api/v1/purchase-requisitions/{id}', { params: { path: { id } } }),
  );
  if (!requisition.commands.includes('update')) redirect(`/pembelian/pr/${id}`);
  const [departments, warehouses] = await Promise.all([
    loadOptions.myDepartments(api),
    loadOptions.warehouses(api),
  ]);
  return (
    <>
      <PageHeader title={`Ubah ${requisition.prNo}`} />
      <RequisitionForm
        requisition={requisition}
        departments={departments}
        warehouses={warehouses}
      />
    </>
  );
}
