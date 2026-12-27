import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { CustomerInvoiceForm } from '@/features/receivables/customer-invoice-form';
import { invoiceGroupOf, isDue } from '@/features/receivables/types';
import { today } from '@/lib/format';
import { first, type RawParams } from '@/lib/list-params';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Faktur customer baru' };

const LIST = '/piutang/belum-difaktur';

/** Semua yang bisa ditagih dari satu kelompok. Yang belum ditagih sekarang dihapus barisnya. */
export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'receivable.manage')) return <AccessDenied />;
  const group = first((await searchParams).grup);
  const api = await serverApi();
  const [{ data }, paymentTerms, vatRates] = await Promise.all([
    api.GET('/api/v1/billable-documents'),
    loadOptions.paymentTerms(api),
    loadOptions.taxRates(api, 'VAT_OUTPUT'),
  ]);
  const now = today();
  const sources = (data ?? []).filter((row) => invoiceGroupOf(row) === group && isDue(row, now));
  if (sources.length === 0) redirect(LIST);
  return (
    <>
      <PageHeader title={`Faktur ${sources[0]!.customer.name}`} />
      <CustomerInvoiceForm
        sources={sources}
        paymentTerms={paymentTerms}
        vatRates={vatRates}
        cancelPath={LIST}
      />
    </>
  );
}
