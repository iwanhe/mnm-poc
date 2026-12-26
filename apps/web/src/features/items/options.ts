import 'server-only';
import { optionOf } from '@/features/master-data/types';
import type { serverApi } from '@/lib/server-api';

type Api = Awaited<ReturnType<typeof serverApi>>;

/** Pilihan kategori dan satuan aktif untuk form item dan request item. */
export async function loadItemOptions(api: Api) {
  const [categories, uoms] = await Promise.all([
    loadAll((page) =>
      api.GET('/api/v1/item-categories', {
        params: { query: { active: true, page, pageSize: 100 } },
      }),
    ),
    loadAll((page) =>
      api.GET('/api/v1/uoms', { params: { query: { active: true, page, pageSize: 100 } } }),
    ),
  ]);
  return {
    uoms: uoms.map(optionOf),
    categories: categories
      .map(({ id, code, name, itemType }) => ({
        value: id,
        label: `${itemType.code}.${code} - ${name}`,
      }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };
}

async function loadAll<T>(
  load: (page: number) => Promise<{ data?: { items: T[]; total: number } }>,
): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const { data } = await load(page);
    if (!data) throw new Error('Gagal memuat pilihan form');
    items.push(...data.items);
    if (items.length >= data.total || data.items.length === 0) return items;
  }
}
