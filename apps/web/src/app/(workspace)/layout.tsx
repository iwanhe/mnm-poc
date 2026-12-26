import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Toolbar from '@mui/material/Toolbar';
import type { ReactNode } from 'react';
import { can, requireUser } from '@/features/auth/current-user';
import { LogoutButton } from '@/features/auth/logout-button';

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();

  return (
    <>
      <AppBar position="static">
        <Toolbar>
          <Button color="inherit" href="/" sx={{ typography: 'h6', minWidth: 0 }}>
            MBMS
          </Button>
          <Box component="nav" sx={{ flexGrow: 1 }}>
            {can(user, 'user.read') && (
              <Button color="inherit" href="/user">
                User
              </Button>
            )}
          </Box>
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
