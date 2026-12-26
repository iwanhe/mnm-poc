import 'server-only';
import { optionOf } from '@/features/master-data/types';
import type { serverApi } from '@/lib/server-api';

export async function loadPaymentTerms(api: Awaited<ReturnType<typeof serverApi>>) {
  const { data } = await api.GET('/api/v1/payment-terms', {
    params: { query: { active: true, pageSize: 100 } },
  });
  if (!data) throw new Error('Gagal memuat termin pembayaran');
  return data.items.map(optionOf);
}
