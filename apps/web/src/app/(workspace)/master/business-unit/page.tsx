import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { BusinessUnitForm } from '@/features/master-data/business-unit-form';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';
import { listParams, masterQuery, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Business Unit' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'master-data.read')) return <AccessDenied />;

  const params = listParams(await searchParams);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/business-units', {
    params: { query: masterQuery(params, PAGE_SIZE) },
  });
  if (!data) throw new Error('Gagal memuat Business Unit');

  return (
    <MasterList
      path="/master/business-unit"
      title="Business Unit"
      noun="Business Unit"
      resource="business-units"
      params={params}
      data={data}
      manage={
        can(user, 'master-data.manage')
          ? { add: <BusinessUnitForm />, edit: (row) => <BusinessUnitForm record={row} /> }
          : undefined
      }
    />
  );
}
