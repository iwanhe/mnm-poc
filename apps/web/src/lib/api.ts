import 'server-only';
import { createApiClient } from '@mbms/api-client';

/** Dipakai Server Component. Alamat internal API tidak pernah dikirim ke browser. */
export const api = createApiClient({
  baseUrl: process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3001',
});
