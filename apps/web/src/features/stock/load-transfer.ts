import 'server-only';
import { notFound } from 'next/navigation';
import type { serverApi } from '@/lib/server-api';

export async function loadTransfer(api: Awaited<ReturnType<typeof serverApi>>, id: string) {
  const { data, response } = await api.GET('/api/v1/stock-transfers/{id}', {
    params: { path: { id } },
  });
  // 400 berarti alamatnya bukan id yang sah.
  if (response.status === 404 || response.status === 400) notFound();
  if (!data) throw new Error('Gagal memuat transfer');
  return data;
}
