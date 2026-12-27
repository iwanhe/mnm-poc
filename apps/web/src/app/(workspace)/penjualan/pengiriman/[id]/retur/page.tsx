import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { CustomerReturnForm } from '@/features/sales/customer-return-form';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Retur customer' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'customer-return.create')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const delivery = await loadDocument(
    api.GET('/api/v1/deliveries/{id}', { params: { path: { id } } }),
  );
  if (!delivery.commands.includes('return')) redirect(`/penjualan/pengiriman/${id}`);
  return (
    <>
      <PageHeader title={`Retur dari ${delivery.deliveryNo}`} />
      <CustomerReturnForm delivery={delivery} />
    </>
  );
}
