import Stack from '@mui/material/Stack';
import type { ReactNode } from 'react';

/** Deretan tombol di kepala dokumen. Di layar sempit turun ke baris berikutnya. */
export function DocumentActions({ children }: { children: ReactNode }) {
  return (
    <Stack
      direction="row"
      spacing={1}
      useFlexGap
      sx={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}
    >
      {children}
    </Stack>
  );
}
