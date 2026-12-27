import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { InvoiceForm } from '@/features/payables/invoice-form';
import { loadGeneralOptions, loadInvoiceOptions } from '@/features/payables/load-invoice-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Faktur biaya umum' };

export default async function Page() {
  const user = await requireUser();
  if (!can(user, 'payable.manage')) return <AccessDenied />;
  const api = await serverApi();
  const [options, general] = await Promise.all([loadInvoiceOptions(api), loadGeneralOptions(api)]);
  return (
    <>
      <PageHeader title="Faktur biaya umum" />
      <InvoiceForm options={options} general={general} cancelPath="/utang/faktur" />
    </>
  );
}
