import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { loadDestinations } from '@/features/stock/load-destinations';
import { TransferForm } from '@/features/stock/transfer-form';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Transfer baru' };

export default async function Page() {
  const user = await requireUser();
  if (!can(user, 'stock-transfer.create')) return <AccessDenied />;
  return (
    <>
      <PageHeader title="Transfer baru" />
      <TransferForm destinations={await loadDestinations(await serverApi())} />
    </>
  );
}
