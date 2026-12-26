import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { CurrencyForm } from '@/features/master-data/currency-form';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';

import { listParams, masterQuery, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Mata uang' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'master-data.read')) return <AccessDenied />;

  const params = listParams(await searchParams);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/currencies', {
    params: { query: masterQuery(params, PAGE_SIZE) },
  });
  if (!data) throw new Error('Gagal memuat mata uang');

  return (
    <MasterList
      path="/master/mata-uang"
      title="Mata uang"
      noun="mata uang"
      resource="currencies"
      params={params}
      data={data}

      manage={
        can(user, 'master-data.manage')
          ? { add: <CurrencyForm />, edit: (row) => <CurrencyForm record={row} /> }
          : undefined
      }
    />
  );
}
