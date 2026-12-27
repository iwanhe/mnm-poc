import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { PaymentForm } from '@/features/payables/payment-form';
import { first, type RawParams } from '@/lib/list-params';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Pembayaran baru' };

const LIST = '/utang/jatuh-tempo';

/** Semua utang ke satu vendor di satu BU. Yang belum dibayar sekarang dihapus barisnya. */
export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'payable.manage')) return <AccessDenied />;
  const raw = await searchParams;
  const vendorId = first(raw.vendor);
  const businessUnitId = first(raw.bu);
  if (!vendorId || !businessUnitId) redirect(LIST);
  const api = await serverApi();
  const [{ data }, bankAccounts] = await Promise.all([
    api.GET('/api/v1/payable-invoices', { params: { query: { vendorId, businessUnitId } } }),
    loadOptions.bankAccounts(api),
  ]);
  if (!data?.length) redirect(LIST);
  return (
    <>
      <PageHeader title={`Bayar ${data[0]!.vendor.name}`} />
      <PaymentForm
        bankAccounts={bankAccounts}
        cancelPath={LIST}
        invoices={{
          vendorId,
          businessUnitId,
          lines: data.map((row) => ({
            invoiceId: row.id,
            label: `${row.invoiceNo}, ${row.vendorInvoiceNo}`,
            dueDate: row.dueDate,
            limit: row.payable,
            amount: row.payable,
          })),
        }}
      />
    </>
  );
}
