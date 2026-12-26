import type { components } from '@mbms/api-client';

type Schemas = components['schemas'];

export type TransferDetail = Schemas['TransferDetailDto'];
export type TransferType = Schemas['TransferType'];

export const TRANSFER_TYPES: Record<TransferType, string> = {
  INTERNAL: 'Dalam gudang',
  TO_PRODUCTION: 'Ke produksi',
  PRODUCTION_RETURN: 'Kembali dari produksi',
  INTER_WAREHOUSE: 'Antar gudang',
};

export const TRANSFER_STATUSES: Record<Schemas['TransferStatus'], string> = {
  DRAFT: 'Draft',
  RESERVED: 'Stok dipesan',
  IN_TRANSIT: 'Dalam perjalanan',
  POSTED: 'Selesai',
  RECEIVED: 'Diterima',
  CANCELLED: 'Dibatalkan',
};
