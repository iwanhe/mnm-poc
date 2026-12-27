import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { loadPrices, sourceOf } from '@/features/sales/price-options';
import { SalesOrderForm } from '@/features/sales/sales-order-form';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Ubah Sales Order' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const order = await loadDocument(
    api.GET('/api/v1/sales-orders/{id}', { params: { path: { id } } }),
  );
  if (!order.commands.includes('update')) redirect(`/penjualan/so/${id}`);
  const from = sourceOf(order);
  const [{ options }, paymentTerms] = await Promise.all([
    loadPrices(api, from),
    loadOptions.paymentTerms(api),
  ]);
  return (
    <>
      <PageHeader title={`Ubah ${order.orderNo}`} />
      <SalesOrderForm
        from={from}
        prices={options}
        order={order}
        paymentTerms={paymentTerms}
        cancelPath={`/penjualan/so/${id}`}
      />
    </>
  );
}
