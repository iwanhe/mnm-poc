import AppBar from '@mui/material/AppBar';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { requireUser } from '@/features/auth/current-user';
import { LogoutButton } from '@/features/auth/logout-button';

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  await requireUser();

  return (
    <>
      <AppBar position="static">
        <Toolbar>
          <Typography variant="h6" component="span" sx={{ flexGrow: 1 }}>
            MBMS
          </Typography>
          <Button color="inherit" href="/ganti-password">
            Ganti password
          </Button>
          <LogoutButton />
        </Toolbar>
      </AppBar>
      <Container component="main" sx={{ py: 4 }}>
        {children}
      </Container>
    </>
  );
}
