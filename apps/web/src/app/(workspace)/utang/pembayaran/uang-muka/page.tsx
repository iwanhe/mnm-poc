import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { loadAdvanceOptions } from '@/features/payables/load-advance-options';
import { PaymentForm } from '@/features/payables/payment-form';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Uang muka vendor' };

export default async function Page() {
  const user = await requireUser();
  if (!can(user, 'payable.manage')) return <AccessDenied />;
  const api = await serverApi();
  const [bankAccounts, advance] = await Promise.all([
    loadOptions.bankAccounts(api),
    loadAdvanceOptions(api),
  ]);
  return (
    <>
      <PageHeader title="Uang muka vendor" />
      <PaymentForm bankAccounts={bankAccounts} advance={advance} cancelPath="/utang/pembayaran" />
    </>
  );
}
