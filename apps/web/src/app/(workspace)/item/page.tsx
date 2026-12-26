import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { can, requireUser } from '@/features/auth/current-user';
import { ItemForm } from '@/features/items/item-form';
import { loadItemOptions } from '@/features/items/options';
import { MasterList, PAGE_SIZE } from '@/features/master-data/master-list';
import { formatDecimal } from '@/lib/format';
import { first, listParams, masterQuery, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Daftar item' };

const yesNo = (value: boolean) => (value ? 'Ya' : 'Tidak');

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'master-data.read')) return <AccessDenied />;

  const raw = await searchParams;
  const params = listParams(raw);
  const api = await serverApi();
  const { categories, uoms } = await loadItemOptions(api);
  const itemCategoryId = categories.find(({ value }) => value === first(raw.kategori))?.value;
  const { data } = await api.GET('/api/v1/items', {
    params: {
      query: { ...masterQuery(params, PAGE_SIZE), ...(itemCategoryId && { itemCategoryId }) },
    },
  });
  if (!data) throw new Error('Gagal memuat item');

  return (
    <MasterList
      path="/item"
      title="Daftar item"
      noun="item"
      resource="items"
      params={params}
      data={data}
      filters={[
        { name: 'kategori', label: 'Kategori', value: itemCategoryId ?? '', options: categories },
      ]}
      columns={[
        { header: 'Satuan', render: (row) => row.uom.code },
        { header: 'Stok', render: (row) => yesNo(row.stockable) },
        { header: 'Lot', render: (row) => yesNo(row.lotControl) },
        { header: 'Stok minimum', render: (row) => formatDecimal(row.minStock) },
        { header: 'Kode ERP', render: (row) => row.erpItemCode ?? '-' },
      ]}
      manage={
        can(user, 'master-data.manage')
          ? {
              add: <ItemForm categories={categories} uoms={uoms} />,
              edit: (row) => <ItemForm record={row} categories={categories} uoms={uoms} />,
            }
          : undefined
      }
    />
  );
}
