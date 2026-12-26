'use client';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { useAuthForm } from './use-auth-form';

export function ChangePasswordForm({ username }: { username: string }) {
  const { error, pending, onSubmit } = useAuthForm(async (form) => {
    const newPassword = String(form.get('newPassword'));
    if (newPassword !== form.get('confirmation')) {
      return { ok: false, problem: 'Ulangi password baru dengan isi yang sama' };
    }
    return outcomeOf(
      browserApi.POST('/api/v1/auth/change-password', {
        body: { currentPassword: String(form.get('currentPassword')), newPassword },
      }),
    );
  });

  return (
    <Stack component="form" method="post" onSubmit={onSubmit} spacing={2}>
      {error && <Alert severity="error">{error}</Alert>}
      {/* Membantu password manager menyimpan password baru ke akun yang benar. */}
      <input type="hidden" name="username" autoComplete="username" defaultValue={username} />
      <TextField
        name="currentPassword"
        label="Password sekarang"
        type="password"
        autoComplete="current-password"
        autoFocus
        required
        slotProps={{ htmlInput: { maxLength: 128 } }}
      />
      <TextField
        name="newPassword"
        label="Password baru"
        type="password"
        autoComplete="new-password"
        required
        helperText="Minimal 12 karakter dan tidak memuat username"
        slotProps={{ htmlInput: { minLength: 12, maxLength: 128 } }}
      />
      <TextField
        name="confirmation"
        label="Ulangi password baru"
        type="password"
        autoComplete="new-password"
        required
        slotProps={{ htmlInput: { maxLength: 128 } }}
      />
      <Button type="submit" variant="contained" size="large" loading={pending}>
        Simpan password
      </Button>
    </Stack>
  );
}
