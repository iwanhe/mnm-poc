'use client';

import type { components } from '@mbms/api-client';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal } from '@/lib/format';
import { SearchPicker } from './search-picker';

type Balance = components['schemas']['StockBalanceDto'];

export function balanceLabel({ item, location, bin, lot, owner, qtyAvailable }: Balance): string {
  return [
    `${item.code} ${item.name}`,
    bin ? `${location.code} / ${bin.code}` : location.code,
    ...(lot ? [`lot ${lot.lotNo}`] : []),
    ...(owner ? [`milik ${owner.name}`] : []),
    `tersedia ${formatDecimal(qtyAvailable)} ${item.uom}`,
  ].join(' | ');
}

export interface BalanceFilter {
  locationId?: string;
  warehouseId?: string;
  itemId?: string;
  locationType?: components['schemas']['LocationType'];
  customerOwned?: boolean;
}

interface Props {
  name: string;
  label: string;
  helperText: string | undefined;
  error: boolean;
  initial?: Balance | undefined;
  filter?: BalanceFilter | undefined;
}

/** Memilih satu baris saldo: item, tempat, lot, dan pemilik sekaligus. */
export function BalancePicker({ initial, filter, ...field }: Props) {
  return (
    <SearchPicker
      {...field}
      initial={initial}
      optionLabel={balanceLabel}
      searchText={({ item }) => item.code}
      search={async (search, signal) => {
        const { data } = await browserApi.GET('/api/v1/stock-balances', {
          params: { query: { search, pageSize: 20, ...filter } },
          signal,
        });
        return data?.items;
      }}
    />
  );
}
