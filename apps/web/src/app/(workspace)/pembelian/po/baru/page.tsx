import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { NoLines } from '@/features/purchasing/no-lines';
import { OrderForm } from '@/features/purchasing/order-form';
import { all, type RawParams } from '@/lib/list-params';
import { loadOpenLines, loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Purchase Order baru' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'purchase-order.create')) return <AccessDenied />;
  const api = await serverApi();
  const [lines, vendors, paymentTerms] = await Promise.all([
    loadOpenLines(api, all((await searchParams).baris)),
    loadOptions.vendors(api),
    loadOptions.paymentTerms(api),
  ]);
  return (
    <>
      <PageHeader title="Purchase Order baru" />
      {lines.length === 0 ? (
        <NoLines />
      ) : (
        <OrderForm source={lines} vendors={vendors} paymentTerms={paymentTerms} />
      )}
    </>
  );
}
