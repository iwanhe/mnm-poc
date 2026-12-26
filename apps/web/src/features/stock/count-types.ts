import type { components } from '@mbms/api-client';

type Schemas = components['schemas'];

export type StockCount = Schemas['StockCountDetailDto'];

export const COUNT_STATUSES: Record<Schemas['StockCountStatus'], string> = {
  DRAFT: 'Direncanakan',
  COUNTING: 'Sedang dihitung',
  SUBMITTED: 'Menunggu approval',
  REJECTED: 'Ditolak',
  POSTED: 'Selesai',
  CANCELLED: 'Dibatalkan',
};
