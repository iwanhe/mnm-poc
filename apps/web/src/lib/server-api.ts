import 'server-only';
import { createApiClient } from '@mbms/api-client';
import { cookies } from 'next/headers';

/** Dipakai Server Component. Meneruskan cookie user; alamat internal API tidak dikirim ke browser. */
export async function serverApi() {
  return createApiClient({
    baseUrl: process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3001',
    headers: { cookie: (await cookies()).toString() },
  });
}
