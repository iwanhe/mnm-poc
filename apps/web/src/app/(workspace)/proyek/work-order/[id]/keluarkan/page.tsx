import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { WorkOrderIssueForm } from '@/features/projects/work-order-issue-form';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Keluarkan material' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const order = await loadDocument(
    api.GET('/api/v1/work-orders/{id}', { params: { path: { id } } }),
  );
  if (!order.commands.includes('issue')) redirect(`/proyek/work-order/${id}`);
  const stock = await loadDocument(
    api.GET('/api/v1/work-orders/{id}/stock', { params: { path: { id } } }),
  );
  return (
    <>
      <PageHeader title={`Keluarkan material ${order.woNo}`} />
      {stock.length > 0 ? (
        <WorkOrderIssueForm order={order} stock={stock} />
      ) : (
        <Typography>
          Semua rencana material sudah dikeluarkan, atau stok siap pakainya belum ada.
        </Typography>
      )}
    </>
  );
}
