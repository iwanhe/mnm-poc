import Link from '@mui/material/Link';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { LocationForm } from '@/features/master-data/location-form';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';
import {
  LOCATION_TYPE_OPTIONS,
  LOCATION_TYPES,
  type LocationType,
  optionOf,
} from '@/features/master-data/types';
import { first, listParams, masterQuery, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Lokasi' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'master-data.read')) return <AccessDenied />;

  const raw = await searchParams;
  const params = listParams(raw);
  const api = await serverApi();
  const { data: found } = await api.GET('/api/v1/warehouses', {
    params: { query: { pageSize: 100 } },
  });
  if (!found) throw new Error('Gagal memuat gudang');
  const warehouseId = found.items.find(({ id }) => id === first(raw.gudang))?.id;
  const type = Object.hasOwn(LOCATION_TYPES, first(raw.tipe))
    ? (first(raw.tipe) as LocationType)
    : undefined;
  const { data } = await api.GET('/api/v1/locations', {
    params: {
      query: {
        ...masterQuery(params, PAGE_SIZE),
        ...(warehouseId && { warehouseId }),
        ...(type && { type }),
      },
    },
  });
  if (!data) throw new Error('Gagal memuat lokasi');
  const active = found.items.filter((warehouse) => warehouse.active).map(optionOf);

  return (
    <MasterList
      path="/master/lokasi"
      title="Lokasi"
      noun="lokasi"
      resource="locations"
      params={params}
      data={data}
      filters={[
        {
          name: 'gudang',
          label: 'Gudang',
          value: warehouseId ?? '',
          options: found.items.map(optionOf),
        },
        { name: 'tipe', label: 'Tipe', value: type ?? '', options: LOCATION_TYPE_OPTIONS },
      ]}
      columns={[
        { header: 'Gudang', render: (row) => row.warehouse.code },
        { header: 'Tipe', render: (row) => LOCATION_TYPES[row.type] },
        { header: 'IO', render: (row) => row.ioCode ?? '-' },
        {
          header: 'Bin',
          render: (row) =>
            row.binControl ? <Link href={`/master/bin?lokasi=${row.id}`}>Lihat bin</Link> : '-',
        },
      ]}
      manage={
        can(user, 'master-data.manage')
          ? {
              add: <LocationForm warehouses={active} />,
              edit: (row) => <LocationForm record={row} warehouses={active} />,
            }
          : undefined
      }
    />
  );
}
