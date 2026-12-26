import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { WarehouseForm } from '@/features/master-data/warehouse-form';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';
import { optionOf } from '@/features/master-data/types';
import { first, listParams, masterQuery, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Gudang' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'master-data.read')) return <AccessDenied />;

  const raw = await searchParams;
  const params = listParams(raw);
  const api = await serverApi();
  const { data: units } = await api.GET('/api/v1/business-units/readable');
  const businessUnits = (units ?? []).map(optionOf);
  const businessUnitId = businessUnits.find(({ value }) => value === first(raw.bu))?.value;
  const { data } = await api.GET('/api/v1/warehouses', {
    params: {
      query: { ...masterQuery(params, PAGE_SIZE), ...(businessUnitId && { businessUnitId }) },
    },
  });
  if (!units || !data) throw new Error('Gagal memuat gudang');

  return (
    <MasterList
      path="/master/gudang"
      title="Gudang"
      noun="gudang"
      resource="warehouses"
      params={params}
      data={data}
      filters={[
        { name: 'bu', label: 'Business Unit', value: businessUnitId ?? '', options: businessUnits },
      ]}
      columns={[
        { header: 'Business Unit', render: (row) => row.businessUnit.name },
        { header: 'Alamat', render: (row) => row.address ?? '-' },
      ]}
      manage={
        can(user, 'master-data.manage')
          ? {
              add: <WarehouseForm businessUnits={businessUnits} />,
              edit: (row) => <WarehouseForm record={row} businessUnits={businessUnits} />,
            }
          : undefined
      }
    />
  );
}
