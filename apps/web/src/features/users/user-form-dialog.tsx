'use client';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { type FormEvent, useState } from 'react';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { type Access, AccessFields } from './access-fields';
import type { FormOptions, User } from './types';

interface Props {
  options: FormOptions;
  /** Kosong berarti membuat user baru. */
  user?: User | undefined;
  onClose: () => void;
  onSaved: (result?: { username: string; temporaryPassword: string }) => void;
}

export function UserFormDialog({ options, user, onClose, onSaved }: Props) {
  const [access, setAccess] = useState<Access>({
    roles: user?.roles.map((role) => role.code) ?? [],
    businessUnitIds: user?.businessUnits.map((unit) => unit.id) ?? [],
    departmentIds: user?.departments.map((department) => department.id) ?? [],
  });
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const displayName = String(form.get('displayName'));
    const username = String(form.get('username') ?? '')
      .trim()
      .toLowerCase();
    setError(undefined);
    setPending(true);

    if (user) {
      const outcome = await outcomeOf(
        browserApi.PUT('/api/v1/users/{id}', {
          params: { path: { id: user.id } },
          body: { displayName, ...access, version: user.version },
        }),
      );
      if (outcome.ok) return onSaved();
      setError(outcome.problem);
    } else {
      const outcome = await outcomeOf(
        browserApi.POST('/api/v1/users', { body: { username, displayName, ...access } }),
      );
      if (outcome.ok && outcome.data) {
        return onSaved({ username, temporaryPassword: outcome.data.temporaryPassword });
      }
      if (!outcome.ok) setError(outcome.problem);
    }
    setPending(false);
  }

  return (
    <Dialog open onClose={pending ? undefined : onClose} fullWidth maxWidth="sm">
      <form method="post" onSubmit={onSubmit}>
        <DialogTitle>{user ? `Ubah ${user.username}` : 'Tambah user'}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {error && <Alert severity="error">{error}</Alert>}
            {!user && (
              <TextField
                name="username"
                label="Username"
                required
                autoFocus
                autoComplete="off"
                helperText="3-50 karakter: huruf, angka, titik, garis bawah, atau tanda hubung"
                slotProps={{
                  htmlInput: {
                    pattern: '\\s*[A-Za-z0-9._\\-]{3,50}\\s*',
                    autoCapitalize: 'none',
                    spellCheck: false,
                  },
                }}
              />
            )}
            <TextField
              name="displayName"
              label="Nama"
              required
              autoComplete="off"
              defaultValue={user?.displayName}
              slotProps={{ htmlInput: { maxLength: 100 } }}
            />
            <AccessFields options={options} value={access} onChange={setAccess} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={pending}>
            Batal
          </Button>
          <Button type="submit" variant="contained" loading={pending}>
            Simpan
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
