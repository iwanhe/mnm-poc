import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { PriceAgreementForm } from '@/features/sales/price-agreement-form';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Ubah harga' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const record = await loadDocument(
    api.GET('/api/v1/price-agreements/{id}', { params: { path: { id } } }),
  );
  if (!record.commands.includes('update')) redirect(`/penjualan/harga/${id}`);
  const [customers, paymentTerms] = await Promise.all([
    loadOptions.customers(api),
    loadOptions.paymentTerms(api),
  ]);
  return (
    <>
      <PageHeader title={`Ubah ${record.docNo}`} />
      <PriceAgreementForm
        kind={record.kind}
        record={record}
        customers={customers}
        paymentTerms={paymentTerms}
      />
    </>
  );
}
