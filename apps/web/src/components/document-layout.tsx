import Box from '@mui/material/Box';
import type { ReactNode } from 'react';

/** Isi dokumen di kiri, panel approval di kanan. Di HP panelnya pindah ke bawah. */
export function DocumentLayout({ children, side }: { children: ReactNode; side: ReactNode }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gap: 3,
        gridTemplateColumns: { md: 'minmax(0, 1fr) 360px' },
        alignItems: 'start',
      }}
    >
      <div>{children}</div>
      {side}
    </Box>
  );
}
