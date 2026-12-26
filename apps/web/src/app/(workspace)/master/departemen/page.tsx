import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { DepartmentForm } from '@/features/master-data/department-form';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';
import { optionOf } from '@/features/master-data/types';
import { first, listParams, masterQuery, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Departemen' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'master-data.read')) return <AccessDenied />;

  const raw = await searchParams;
  const params = listParams(raw);
  const api = await serverApi();
  const { data: units } = await api.GET('/api/v1/business-units/readable');
  const businessUnits = (units ?? []).map(optionOf);
  const businessUnitId = businessUnits.find(({ value }) => value === first(raw.bu))?.value;
  const { data } = await api.GET('/api/v1/departments', {
    params: {
      query: { ...masterQuery(params, PAGE_SIZE), ...(businessUnitId && { businessUnitId }) },
    },
  });
  if (!units || !data) throw new Error('Gagal memuat departemen');

  return (
    <MasterList
      path="/master/departemen"
      title="Departemen"
      noun="departemen"
      resource="departments"
      params={params}
      data={data}
      filters={[
        { name: 'bu', label: 'Business Unit', value: businessUnitId ?? '', options: businessUnits },
      ]}
      columns={[{ header: 'Business Unit', render: (row) => row.businessUnit?.name ?? 'Semua BU' }]}
      manage={
        can(user, 'master-data.manage')
          ? {
              add: <DepartmentForm businessUnits={businessUnits} />,
              edit: (row) => <DepartmentForm record={row} businessUnits={businessUnits} />,
            }
          : undefined
      }
    />
  );
}
