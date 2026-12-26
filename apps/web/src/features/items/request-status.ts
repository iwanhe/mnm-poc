import type { components } from '@mbms/api-client';

export const REQUEST_STATUSES: Record<components['schemas']['ItemRequestStatus'], string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Menunggu approval',
  APPROVED: 'Disetujui',
  REJECTED: 'Ditolak',
  ITEM_CREATED: 'Item dibuat',
};
