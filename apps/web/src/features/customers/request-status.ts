import type { components } from '@mbms/api-client';

type Schemas = components['schemas'];

export const CUSTOMER_REQUEST_STATUSES: Record<Schemas['CustomerRequestStatus'], string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Menunggu approval',
  REJECTED: 'Ditolak',
  APPLIED: 'Diterapkan',
};

export const CUSTOMER_REQUEST_TYPES: Record<Schemas['CustomerRequestRowDto']['type'], string> = {
  NEW: 'Customer baru',
  UPDATE: 'Perubahan',
};
