import createClient, { type ClientOptions } from 'openapi-fetch';
import type { paths } from './schema';

/** Klien API bertipe. `schema.d.ts` dibuat dari OpenAPI; jangan diubah manual. */
export function createApiClient(options: ClientOptions) {
  return createClient<paths>(options);
}

export type { components } from './schema';
