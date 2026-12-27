import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { WorkCenterForm } from '@/features/master-data/work-center-form';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';
import { optionOf } from '@/features/master-data/types';
import { first, listParams, masterQuery, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Mesin' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'master-data.read')) return <AccessDenied />;

  const raw = await searchParams;
  const params = listParams(raw);
  const api = await serverApi();
  const { data: units } = await api.GET('/api/v1/business-units/readable');
  const businessUnits = (units ?? []).map(optionOf);
  const businessUnitId = businessUnits.find(({ value }) => value === first(raw.bu))?.value;
  const { data } = await api.GET('/api/v1/work-centers', {
    params: {
      query: { ...masterQuery(params, PAGE_SIZE), ...(businessUnitId && { businessUnitId }) },
    },
  });
  if (!units || !data) throw new Error('Gagal memuat mesin');

  return (
    <MasterList
      path="/master/mesin"
      title="Mesin"
      noun="mesin"
      resource="work-centers"
      params={params}
      data={data}
      filters={[
        { name: 'bu', label: 'Business Unit', value: businessUnitId ?? '', options: businessUnits },
      ]}
      columns={[{ header: 'Business Unit', render: (row) => row.businessUnit.name }]}
      manage={
        can(user, 'master-data.manage')
          ? {
              add: <WorkCenterForm businessUnits={businessUnits} />,
              edit: (row) => <WorkCenterForm record={row} businessUnits={businessUnits} />,
            }
          : undefined
      }
    />
  );
}
