import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { CountForm } from '@/features/stock/count-form';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Isi hasil hitung' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const count = await loadDocument(
    api.GET('/api/v1/stock-counts/{id}', { params: { path: { id } } }),
  );
  if (!count.commands.includes('enter')) redirect(`/stok/opname/${id}`);
  return (
    <>
      <PageHeader title={`Hasil hitung ${count.countNo}`} />
      <CountForm count={count} />
    </>
  );
}
