import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { QuotationForm } from '@/features/sales/quotation-form';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Ubah quotation' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const quotation = await loadDocument(
    api.GET('/api/v1/quotations/{id}', { params: { path: { id } } }),
  );
  if (!quotation.commands.includes('update')) redirect(`/penjualan/quotation/${id}`);
  const inquiry = await loadDocument(
    api.GET('/api/v1/inquiries/{id}', { params: { path: { id: quotation.inquiry.id } } }),
  );
  return (
    <>
      <PageHeader title={`Ubah ${quotation.quotationNo}`} />
      <QuotationForm
        inquiry={inquiry}
        quotation={quotation}
        paymentTerms={await loadOptions.paymentTerms(api)}
      />
    </>
  );
}
