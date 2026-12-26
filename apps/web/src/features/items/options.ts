import 'server-only';
import { loadOptions } from '@/lib/load-options';
import type { serverApi } from '@/lib/server-api';

/** Pilihan kategori dan satuan aktif untuk form item dan request item. */
export async function loadItemOptions(api: Awaited<ReturnType<typeof serverApi>>) {
  const [categories, uoms] = await Promise.all([
    loadOptions.itemCategories(api),
    loadOptions.uoms(api),
  ]);
  return { categories, uoms };
}
