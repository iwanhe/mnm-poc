import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { BinForm } from '@/features/master-data/bin-form';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';
import { optionOf } from '@/features/master-data/types';
import { first, listParams, masterQuery, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Bin' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'master-data.read')) return <AccessDenied />;

  const raw = await searchParams;
  const params = listParams(raw);
  const api = await serverApi();
  const { data: found } = await api.GET('/api/v1/locations', {
    params: { query: { binControl: true, pageSize: 100 } },
  });
  if (!found) throw new Error('Gagal memuat lokasi');
  const location = found.items.find(({ id }) => id === first(raw.lokasi));
  const { data } = await api.GET('/api/v1/bins', {
    params: {
      query: { ...masterQuery(params, PAGE_SIZE), ...(location && { locationId: location.id }) },
    },
  });
  if (!data) throw new Error('Gagal memuat bin');

  return (
    <MasterList
      path="/master/bin"
      title="Bin"
      noun="bin"
      named={false}
      resource="bins"
      params={params}
      data={data}
      filters={[
        {
          name: 'lokasi',
          label: 'Lokasi',
          value: location?.id ?? '',
          options: found.items.map(optionOf),
        },
      ]}
      columns={[
        { header: 'Lokasi', render: (row) => `${row.location.code} - ${row.location.name}` },
      ]}
      manage={
        can(user, 'master-data.manage')
          ? {
              add: (
                <BinForm
                  locations={found.items.filter(({ active }) => active).map(optionOf)}
                  locationId={location?.active ? location.id : ''}
                />
              ),
            }
          : undefined
      }
    />
  );
}
