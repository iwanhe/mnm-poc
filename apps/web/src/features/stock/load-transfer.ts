import 'server-only';
import { loadDocument } from '@/lib/load-document';
import type { serverApi } from '@/lib/server-api';

export const loadTransfer = (api: Awaited<ReturnType<typeof serverApi>>, id: string) =>
  loadDocument(api.GET('/api/v1/stock-transfers/{id}', { params: { path: { id } } }));
