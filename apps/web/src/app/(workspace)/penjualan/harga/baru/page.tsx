import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { PriceAgreementForm } from '@/features/sales/price-agreement-form';
import { PRICE_KINDS } from '@/features/sales/types';
import { oneOf, type RawParams } from '@/lib/list-params';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Harga baru' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'price-agreement.create')) return <AccessDenied />;
  const kind = oneOf(PRICE_KINDS, (await searchParams).jenis) ?? 'PRICE_LIST';
  const api = await serverApi();
  const [customers, paymentTerms] = await Promise.all([
    loadOptions.customers(api),
    loadOptions.paymentTerms(api),
  ]);
  return (
    <>
      <PageHeader title={`${PRICE_KINDS[kind]} baru`} />
      <PriceAgreementForm kind={kind} customers={customers} paymentTerms={paymentTerms} />
    </>
  );
}
