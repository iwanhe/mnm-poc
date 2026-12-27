import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { InquiryForm } from '@/features/sales/inquiry-form';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Ubah inquiry' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const inquiry = await loadDocument(
    api.GET('/api/v1/inquiries/{id}', { params: { path: { id } } }),
  );
  if (!inquiry.commands.includes('update')) redirect(`/penjualan/inquiry/${id}`);
  const [customers, uoms] = await Promise.all([loadOptions.customers(api), loadOptions.uoms(api)]);
  return (
    <>
      <PageHeader title={`Ubah ${inquiry.inquiryNo}`} />
      <InquiryForm inquiry={inquiry} customers={customers} uoms={uoms} />
    </>
  );
}
