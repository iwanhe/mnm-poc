'use client';

import Button from '@mui/material/Button';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { TemporaryPasswordDialog } from './temporary-password-dialog';
import type { FormOptions } from './types';
import { UserFormDialog } from './user-form-dialog';

export function AddUserButton({ options }: { options: FormOptions }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<{ username: string; temporaryPassword: string }>();

  return (
    <>
      <Button variant="contained" onClick={() => setOpen(true)}>
        Tambah user
      </Button>
      {open && (
        <UserFormDialog
          options={options}
          onClose={() => setOpen(false)}
          onSaved={(result) => {
            setOpen(false);
            setCreated(result);
            router.refresh();
          }}
        />
      )}
      {created && (
        <TemporaryPasswordDialog
          username={created.username}
          password={created.temporaryPassword}
          onClose={() => setCreated(undefined)}
        />
      )}
    </>
  );
}
