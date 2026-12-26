import 'server-only';
import { optionOf } from '@/features/master-data/types';
import type { serverApi } from './server-api';

type Api = Awaited<ReturnType<typeof serverApi>>;

const firstHundred = (page: number) => ({
  params: { query: { active: true, page, pageSize: 100 } },
});

/** Pilihan aktif untuk form dan filter. Semua halaman diambil, bukan hanya 100 yang pertama. */
export const loadOptions = {
  uoms: async (api: Api) =>
    (await loadAll((page) => api.GET('/api/v1/uoms', firstHundred(page)))).map(optionOf),

  accounts: async (api: Api) =>
    (await loadAll((page) => api.GET('/api/v1/accounts', firstHundred(page)))).map(optionOf),

  reasonCodes: async (api: Api) =>
    (await loadAll((page) => api.GET('/api/v1/reason-codes', firstHundred(page)))).map(optionOf),

  itemCategories: async (api: Api) =>
    (await loadAll((page) => api.GET('/api/v1/item-categories', firstHundred(page))))
      .map(({ id, code, name, itemType }) => ({
        value: id,
        label: `${itemType.code}.${code} - ${name}`,
      }))
      .sort((a, b) => a.label.localeCompare(b.label)),

  /** BU yang boleh dibaca user. */
  businessUnits: async (api: Api) => {
    const { data } = await api.GET('/api/v1/business-units/readable');
    if (!data) throw new Error('Gagal memuat Business Unit');
    return data.map(optionOf);
  },
};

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
