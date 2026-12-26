'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Snackbar from '@mui/material/Snackbar';
import Typography from '@mui/material/Typography';
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { browserApi } from '@/lib/browser-api';

export interface UserSummary {
  displayName: string;
  roles: string;
}

export function UserMenu({ user }: { user: UserSummary }) {
  const router = useRouter();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [state, setState] = useState<'idle' | 'pending' | 'failed'>('idle');

  async function logout() {
    setAnchor(null);
    setState('pending');
    const status = await browserApi
      .POST('/api/v1/auth/logout')
      .then(({ response }) => response.status)
      .catch(() => 0);
    // 401 berarti sesinya memang sudah berakhir.
    if (status !== 204 && status !== 401) return setState('failed');
    router.replace('/login');
    router.refresh();
  }

  return (
    <>
      <Button
        color="inherit"
        aria-haspopup="menu"
        aria-label={`Akun ${user.displayName}`}
        loading={state === 'pending'}
        onClick={(event) => setAnchor(event.currentTarget)}
        sx={{ textTransform: 'none', maxWidth: 220 }}
      >
        <Box
          component="span"
          sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        >
          {user.displayName}
        </Box>
      </Button>
      <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
        <Box component="li" role="none" sx={{ px: 2, py: 1, maxWidth: 280 }}>
          <Typography variant="body2" color="textSecondary">
            {user.roles}
          </Typography>
        </Box>
        <Divider />
        <MenuItem component={NextLink} href="/ganti-password">
          Ganti password
        </MenuItem>
        <MenuItem onClick={logout}>Keluar</MenuItem>
      </Menu>
      <Snackbar
        open={state === 'failed'}
        autoHideDuration={6000}
        onClose={() => setState('idle')}
        message="Belum berhasil keluar. Coba lagi."
      />
    </>
  );
}
