import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { ReceiptForm } from '@/features/receivables/receipt-form';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Uang muka customer' };

export default async function Page() {
  const user = await requireUser();
  if (!can(user, 'receivable.manage')) return <AccessDenied />;
  const api = await serverApi();
  const [bankAccounts, customers, businessUnits] = await Promise.all([
    loadOptions.bankAccounts(api),
    loadOptions.customers(api),
    loadOptions.businessUnits(api),
  ]);
  return (
    <>
      <PageHeader title="Uang muka customer" />
      <ReceiptForm
        invoices={[]}
        withheldRates={[]}
        bankAccounts={bankAccounts}
        advance={{ customers, businessUnits }}
        cancelPath="/piutang/penerimaan"
      />
    </>
  );
}
