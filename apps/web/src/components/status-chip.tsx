import Chip from '@mui/material/Chip';

export function ActiveChip({ active }: { active: boolean }) {
  return (
    <Chip
      size="small"
      variant="outlined"
      label={active ? 'Aktif' : 'Nonaktif'}
      color={active ? 'success' : 'default'}
    />
  );
}
