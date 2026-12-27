import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { QuotationForm } from '@/features/sales/quotation-form';
import { first, type RawParams } from '@/lib/list-params';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Quotation baru' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'quotation.create')) return <AccessDenied />;
  const id = first((await searchParams).inquiry);
  const api = await serverApi();
  const inquiry = await loadDocument(
    api.GET('/api/v1/inquiries/{id}', { params: { path: { id } } }),
  );
  if (!inquiry.commands.includes('quote')) redirect(`/penjualan/inquiry/${id}`);
  return (
    <>
      <PageHeader title={`Quotation untuk ${inquiry.customer.name}`} />
      <QuotationForm inquiry={inquiry} paymentTerms={await loadOptions.paymentTerms(api)} />
    </>
  );
}
