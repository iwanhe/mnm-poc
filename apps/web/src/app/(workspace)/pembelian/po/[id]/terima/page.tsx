import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { ReceiptForm } from '@/features/purchasing/receipt-form';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Terima barang' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const order = await loadDocument(
    api.GET('/api/v1/purchase-orders/{id}', { params: { path: { id } } }),
  );
  if (!order.commands.includes('receive')) redirect(`/pembelian/po/${id}`);
  const places = await loadOptions.places(api, { warehouseId: order.warehouse.id });
  return (
    <>
      <PageHeader title={`Terima barang ${order.poNo}`} />
      <ReceiptForm order={order} places={places} />
    </>
  );
}
