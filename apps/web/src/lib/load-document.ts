import 'server-only';
import { notFound } from 'next/navigation';

/** Isi dokumen, atau halaman "tidak ditemukan" bila alamatnya salah atau user tidak berhak. */
export async function loadDocument<T>(
  sending: Promise<{ data?: T; response: Response }>,
): Promise<T> {
  const { data, response } = await sending;
  // 400 berarti alamatnya bukan id yang sah.
  if (response.status === 404 || response.status === 400) notFound();
  if (!data) throw new Error(`Gagal memuat dokumen (HTTP ${response.status})`);
  return data;
}
