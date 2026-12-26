import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

/** Isi dokumen sebagai pasangan nama dan nilai. */
export function FactList({ facts }: { facts: (readonly [string, ReactNode])[] }) {
  return (
    <Box
      component="dl"
      sx={{ m: 0, display: 'grid', columnGap: 3, gridTemplateColumns: { sm: '180px 1fr' } }}
    >
      {facts.map(([name, value]) => (
        <Box key={name} sx={{ display: 'contents' }}>
          <Typography component="dt" variant="body2" color="textSecondary" sx={{ pt: 1 }}>
            {name}
          </Typography>
          <Box
            component="dd"
            sx={{ m: 0, pt: { sm: 1 }, overflowWrap: 'anywhere', whiteSpace: 'pre-line' }}
          >
            {value}
          </Box>
        </Box>
      ))}
    </Box>
  );
}
