import type { components } from '@mbms/api-client';

type Schemas = components['schemas'];

export type Requisition = Schemas['RequisitionDetailDto'];

export const REQUISITION_STATUSES: Record<Schemas['RequisitionStatus'], string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Menunggu approval',
  REJECTED: 'Ditolak',
  APPROVED: 'Disetujui',
  ORDERED: 'Sudah dipesan',
  CLOSED: 'Ditutup',
};
