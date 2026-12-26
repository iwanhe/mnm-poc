import Chip, { type ChipProps } from '@mui/material/Chip';
import type { components } from '@mbms/api-client';

type Status = components['schemas']['ItemRequestStatus'];

export const REQUEST_STATUSES: Record<Status, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Menunggu approval',
  APPROVED: 'Disetujui',
  REJECTED: 'Ditolak',
  ITEM_CREATED: 'Item dibuat',
};

const COLORS: Record<Status, ChipProps['color']> = {
  DRAFT: 'default',
  SUBMITTED: 'warning',
  APPROVED: 'info',
  REJECTED: 'error',
  ITEM_CREATED: 'success',
};

export function RequestStatusChip({ status }: { status: Status }) {
  return (
    <Chip
      size="small"
      variant="outlined"
      label={REQUEST_STATUSES[status]}
      color={COLORS[status] ?? 'default'}
    />
  );
}
