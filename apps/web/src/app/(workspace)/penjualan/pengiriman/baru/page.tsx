import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { DeliveryForm } from '@/features/sales/delivery-form';
import { first, type RawParams } from '@/lib/list-params';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Surat jalan baru' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'delivery.create')) return <AccessDenied />;
  const orderId = first((await searchParams).so);
  if (!orderId) redirect('/penjualan/so');
  const api = await serverApi();
  const [order, stock] = await Promise.all([
    loadDocument(api.GET('/api/v1/sales-orders/{id}', { params: { path: { id: orderId } } })),
    loadDocument(
      api.GET('/api/v1/deliveries/deliverable/{orderId}', { params: { path: { orderId } } }),
    ),
  ]);
  return (
    <>
      <PageHeader title={`Surat jalan untuk ${order.orderNo}`} />
      {stock.length > 0 ? (
        <DeliveryForm order={order} stock={stock} />
      ) : (
        <Typography>
          Belum ada stok yang lolos QC untuk sisa Sales Order ini, atau semuanya sudah dikirim.
        </Typography>
      )}
    </>
  );
}
