import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { QuotationForm } from '@/features/purchasing/quotation-form';
import { first, type RawParams } from '@/lib/list-params';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Penawaran vendor' };

interface Props {
  params: Promise<{ id: string }>;
  /** `ganti` berisi id penawaran yang diperbarui. */
  searchParams: Promise<RawParams>;
}

export default async function Page({ params, searchParams }: Props) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const rfq = await loadDocument(api.GET('/api/v1/rfqs/{id}', { params: { path: { id } } }));
  if (!rfq.commands.includes('quote')) redirect(`/pembelian/rfq/${id}`);

  const wanted = first((await searchParams).ganti);
  const quotation = rfq.quotations.find((row) => row.id === wanted);
  const quoted = rfq.quotations.map((row) => row.vendor.id);
  const vendors = quotation
    ? [{ value: quotation.vendor.id, label: quotation.vendor.name }]
    : (await loadOptions.vendors(api)).filter(({ value }) => !quoted.includes(value));
  return (
    <>
      <PageHeader title={`Penawaran untuk ${rfq.rfqNo}`} />
      <QuotationForm rfq={rfq} quotation={quotation} vendors={vendors} />
    </>
  );
}
