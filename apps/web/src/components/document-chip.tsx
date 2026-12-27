import Chip, { type ChipProps } from '@mui/material/Chip';

/** Arti warna sama di semua dokumen, jadi statusnya cukup diberi label di setiap modul. */
const COLORS: Record<string, ChipProps['color']> = {
  SUBMITTED: 'warning',
  CERTIFIED: 'info',
  REJECTED: 'error',
  APPROVED: 'info',
  PAID: 'success',
  RELEASED: 'info',
  PLANNING: 'warning',
  ACTIVE: 'info',
  ITEM_CREATED: 'success',
  APPLIED: 'success',
  RESERVED: 'info',
  IN_TRANSIT: 'warning',
  POSTED: 'success',
  RECEIVED: 'success',
  ISSUED: 'success',
  ORDERED: 'success',
  AWARDED: 'success',
  SENT: 'info',
  CONFIRMED: 'info',
  SHIPPED: 'warning',
  IN_PROGRESS: 'warning',
  COMPLETED: 'success',
  ACCEPTED: 'success',
  DECLINED: 'error',
  COUNTING: 'info',
  BORROWED: 'warning',
  RETURNED: 'success',
};

export function DocumentChip({
  status,
  labels,
}: {
  status: string;
  labels: Record<string, string>;
}) {
  return (
    <Chip
      size="small"
      variant="outlined"
      label={labels[status] ?? status}
      color={COLORS[status] ?? 'default'}
    />
  );
}
