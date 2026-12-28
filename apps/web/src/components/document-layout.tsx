import Box from '@mui/material/Box';
import type { ReactNode } from 'react';

/**
 * Isi dokumen di kiri, panel approval di kanan. Di bawah 1200px panelnya pindah ke bawah: menu kiri
 * sudah memakan tempat, jadi isi dokumen tidak muat di sebelahnya.
 */
export function DocumentLayout({ children, side }: { children: ReactNode; side: ReactNode }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gap: 3,
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 360px' },
        alignItems: 'start',
      }}
    >
      {/* Tabel yang lebih lebar digeser di tempatnya, tidak masuk ke bawah panel. */}
      <Box sx={{ minWidth: 0, overflowX: 'auto' }}>{children}</Box>
      {side}
    </Box>
  );
}
