'use client';

import type { components } from '@mbms/api-client';
import { browserApi } from '@/lib/browser-api';
import { SearchPicker } from './search-picker';

export type PickedItem = Pick<components['schemas']['ItemDto'], 'id' | 'code' | 'name'>;

interface Props {
  name: string;
  label: string;
  helperText: string | undefined;
  error: boolean;
  initial?: PickedItem | undefined;
  /** Hanya item yang masuk stok. */
  stockable?: boolean | undefined;
}

/** Memilih satu item aktif. */
export function ItemPicker({ stockable, initial, ...field }: Props) {
  return (
    <SearchPicker<PickedItem>
      {...field}
      initial={initial}
      optionLabel={(item) => `${item.code} - ${item.name}`}
      searchText={(item) => item.code}
      search={async (search, signal) => {
        const { data } = await browserApi.GET('/api/v1/items', {
          params: {
            query: { search, active: true, pageSize: 20, ...(stockable && { stockable }) },
          },
          signal,
        });
        return data?.items;
      }}
    />
  );
}
