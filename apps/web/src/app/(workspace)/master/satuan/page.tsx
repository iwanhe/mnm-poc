import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { UomForm } from '@/features/master-data/uom-form';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';

import { listParams, masterQuery, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Satuan' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'master-data.read')) return <AccessDenied />;

  const params = listParams(await searchParams);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/uoms', {
    params: { query: masterQuery(params, PAGE_SIZE) },
  });
  if (!data) throw new Error('Gagal memuat satuan');

  return (
    <MasterList
      path="/master/satuan"
      title="Satuan"
      noun="satuan"
      resource="uoms"
      params={params}
      data={data}

      manage={
        can(user, 'master-data.manage')
          ? { add: <UomForm />, edit: (row) => <UomForm record={row} /> }
          : undefined
      }
    />
  );
}
