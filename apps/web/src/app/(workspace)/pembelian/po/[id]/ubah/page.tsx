import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { OrderForm } from '@/features/purchasing/order-form';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Ubah Purchase Order' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const order = await loadDocument(
    api.GET('/api/v1/purchase-orders/{id}', { params: { path: { id } } }),
  );
  if (!order.commands.includes('update')) redirect(`/pembelian/po/${id}`);
  const [vendors, paymentTerms] = await Promise.all([
    loadOptions.vendors(api),
    loadOptions.paymentTerms(api),
  ]);
  return (
    <>
      <PageHeader title={`Ubah ${order.poNo}`} />
      <OrderForm order={order} vendors={vendors} paymentTerms={paymentTerms} />
    </>
  );
}
