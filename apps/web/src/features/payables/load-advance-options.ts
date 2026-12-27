import 'server-only';
import { loadOptions } from '@/lib/load-options';
import type { serverApi } from '@/lib/server-api';

type Api = Awaited<ReturnType<typeof serverApi>>;

export async function loadAdvanceOptions(api: Api) {
  const [vendors, businessUnits, { data }] = await Promise.all([
    loadOptions.vendors(api),
    loadOptions.businessUnits(api),
    api.GET('/api/v1/purchase-orders', {
      params: { query: { status: 'APPROVED', page: 1, pageSize: 100 } },
    }),
  ]);
  const orders = (data?.items ?? []).map(({ id, poNo, vendor }) => ({
    value: id,
    label: `${poNo}, ${vendor.name}`,
  }));
  return { vendors, businessUnits, orders };
}
