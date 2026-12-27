import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { ReceiptForm } from '@/features/receivables/receipt-form';
import { first, type RawParams } from '@/lib/list-params';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Penerimaan kas baru' };

const LIST = '/piutang/belum-lunas';

/** Semua piutang satu customer di satu BU. Yang belum dibayar sekarang dihapus barisnya. */
export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'receivable.manage')) return <AccessDenied />;
  const raw = await searchParams;
  const customerId = first(raw.customer);
  const businessUnitId = first(raw.bu);
  if (!customerId || !businessUnitId) redirect(LIST);
  const api = await serverApi();
  const [{ data }, bankAccounts, withheldRates] = await Promise.all([
    api.GET('/api/v1/receivable-invoices', { params: { query: { customerId, businessUnitId } } }),
    loadOptions.bankAccounts(api),
    loadOptions.taxRates(api, 'WITHHELD'),
  ]);
  if (!data?.length) redirect(LIST);
  return (
    <>
      <PageHeader title={`Penerimaan dari ${data[0]!.customer.name}`} />
      <ReceiptForm
        invoices={data}
        bankAccounts={bankAccounts}
        withheldRates={withheldRates}
        cancelPath={LIST}
      />
    </>
  );
}
