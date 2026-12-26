import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { IssueGoodsForm } from '@/features/requests/issue-goods-form';
import { subtractDecimal } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Keluarkan barang' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const request = await loadDocument(
    api.GET('/api/v1/issue-requests/{id}', { params: { path: { id } } }),
  );
  if (!request.commands.includes('issue')) redirect(`/permintaan-barang/${id}`);
  const lines = request.lines
    .map((line) => ({ ...line, open: subtractDecimal(line.qtyRequested, line.qtyIssued) }))
    .filter((line) => line.open !== '0');
  return (
    <>
      <PageHeader title={`Keluarkan barang ${request.requestNo}`} />
      <IssueGoodsForm request={request} lines={lines} />
    </>
  );
}
