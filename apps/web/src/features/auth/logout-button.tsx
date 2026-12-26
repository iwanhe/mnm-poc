'use client';

import Button from '@mui/material/Button';
import Snackbar from '@mui/material/Snackbar';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { browserApi } from '@/lib/browser-api';

export function LogoutButton() {
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'pending' | 'failed'>('idle');

  async function logout() {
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
      <Button color="inherit" onClick={logout} loading={state === 'pending'}>
        Keluar
      </Button>
      <Snackbar
        open={state === 'failed'}
        autoHideDuration={6000}
        onClose={() => setState('idle')}
        message="Belum berhasil keluar. Coba lagi."
      />
    </>
  );
}
