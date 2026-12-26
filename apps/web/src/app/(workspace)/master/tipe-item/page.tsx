import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { ItemTypeForm } from '@/features/master-data/item-type-form';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';

import { listParams, masterQuery, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Tipe item' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'master-data.read')) return <AccessDenied />;

  const params = listParams(await searchParams);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/item-types', {
    params: { query: masterQuery(params, PAGE_SIZE) },
  });
  if (!data) throw new Error('Gagal memuat tipe item');

  return (
    <MasterList
      path="/master/tipe-item"
      title="Tipe item"
      noun="tipe item"
      resource="item-types"
      params={params}
      data={data}

      columns={[
        { header: 'Masuk stok', render: (row) => (row.stockable ? 'Ya' : 'Tidak') },
        { header: 'Pakai lot', render: (row) => (row.lotControl ? 'Ya' : 'Tidak') },
      ]}
      manage={
        can(user, 'master-data.manage')
          ? { add: <ItemTypeForm />, edit: (row) => <ItemTypeForm record={row} /> }
          : undefined
      }
    />
  );
}
