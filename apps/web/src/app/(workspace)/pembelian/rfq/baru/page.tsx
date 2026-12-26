import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { NoLines } from '@/features/purchasing/no-lines';
import { RfqForm } from '@/features/purchasing/rfq-form';
import { all, type RawParams } from '@/lib/list-params';
import { loadOpenLines } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'RFQ baru' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'purchase-order.create')) return <AccessDenied />;
  const lines = await loadOpenLines(await serverApi(), all((await searchParams).baris));
  return (
    <>
      <PageHeader title="RFQ baru" />
      {lines.length === 0 ? <NoLines /> : <RfqForm lines={lines} />}
    </>
  );
}
