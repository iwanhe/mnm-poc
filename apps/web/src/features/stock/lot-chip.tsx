import Chip, { type ChipProps } from '@mui/material/Chip';
import { LOT_QUALITY, type LotQualityStatus } from './types';

const COLORS: Record<LotQualityStatus, ChipProps['color']> = {
  QUARANTINE: 'warning',
  PASS: 'success',
  HOLD: 'warning',
  REWORK: 'info',
  REJECT: 'error',
};

export function LotChip({ status }: { status: LotQualityStatus }) {
  return (
    <Chip size="small" variant="outlined" label={LOT_QUALITY[status]} color={COLORS[status]} />
  );
}
