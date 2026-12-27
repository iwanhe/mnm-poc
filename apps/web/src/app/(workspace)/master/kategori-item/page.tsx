import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { ItemCategoryForm } from '@/features/master-data/item-category-form';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';
import { LOT_STATUSES, MATERIAL_GROUPS, optionOf } from '@/features/master-data/types';
import { formatDecimal } from '@/lib/format';
import { first, listParams, masterQuery, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Kategori item' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'master-data.read')) return <AccessDenied />;

  const raw = await searchParams;
  const params = listParams(raw);
  const api = await serverApi();
  const { data: found } = await api.GET('/api/v1/item-types', {
    params: { query: { pageSize: 100 } },
  });
  const itemTypeId = found?.items.find(({ id }) => id === first(raw.tipe))?.id;
  const itemTypes = (found?.items ?? []).filter(({ active }) => active).map(optionOf);
  const { data } = await api.GET('/api/v1/item-categories', {
    params: { query: { ...masterQuery(params, PAGE_SIZE), ...(itemTypeId && { itemTypeId }) } },
  });
  if (!data || !found) throw new Error('Gagal memuat kategori item');

  return (
    <MasterList
      path="/master/kategori-item"
      title="Kategori item"
      noun="kategori item"
      resource="item-categories"
      params={params}
      data={data}
      filters={[
        {
          name: 'tipe',
          label: 'Tipe item',
          value: itemTypeId ?? '',
          options: found.items.map(optionOf),
        },
      ]}
      columns={[
        { header: 'Tipe item', render: (row) => `${row.itemType.code} - ${row.itemType.name}` },
        { header: 'Status lot', render: (row) => LOT_STATUSES[row.defaultLotStatus] },
        { header: 'Kelompok material', render: (row) => MATERIAL_GROUPS[row.materialGroup] },
        { header: 'Kelas biaya', render: (row) => row.costClass },
        {
          header: 'Toleransi terima',
          render: (row) => `${formatDecimal(row.overReceiptPct)}%`,
        },
      ]}
      manage={
        can(user, 'master-data.manage')
          ? {
              add: <ItemCategoryForm itemTypes={itemTypes} />,
              edit: (row) => <ItemCategoryForm record={row} itemTypes={itemTypes} />,
            }
          : undefined
      }
    />
  );
}
