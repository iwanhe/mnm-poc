import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

export function PageHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <Stack
      direction="row"
      spacing={2}
      sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 2 }}
    >
      <Typography component="h1" variant="h5">
        {title}
      </Typography>
      {action}
    </Stack>
  );
}
