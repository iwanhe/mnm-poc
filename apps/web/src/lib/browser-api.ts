import { createApiClient } from '@mbms/api-client';

/** Dipakai Client Component. Alamatnya sama dengan web, jadi cookie sesi terkirim sendiri. */
export const browserApi = createApiClient({ baseUrl: '' });
