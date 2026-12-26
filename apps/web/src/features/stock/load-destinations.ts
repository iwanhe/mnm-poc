import 'server-only';
import type { serverApi } from '@/lib/server-api';

export async function loadDestinations(api: Awaited<ReturnType<typeof serverApi>>) {
  const { data } = await api.GET('/api/v1/stock-transfers/destinations');
  if (!data) throw new Error('Gagal memuat tujuan transfer');
  return data.map(({ locationId, binId, label }) => ({
    value: `${locationId}/${binId ?? ''}`,
    label,
  }));
}
