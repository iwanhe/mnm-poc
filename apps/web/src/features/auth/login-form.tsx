'use client';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { useAuthForm } from './use-auth-form';

export function LoginForm() {
  const { error, pending, onSubmit } = useAuthForm((form) =>
    outcomeOf(
      browserApi.POST('/api/v1/auth/login', {
        body: { username: String(form.get('username')), password: String(form.get('password')) },
      }),
    ),
  );

  return (
    <Stack component="form" method="post" onSubmit={onSubmit} spacing={2}>
      {error && <Alert severity="error">{error}</Alert>}
      <TextField
        name="username"
        label="Username"
        autoComplete="username"
        autoFocus
        required
        slotProps={{ htmlInput: { maxLength: 50, autoCapitalize: 'none', spellCheck: false } }}
      />
      <TextField
        name="password"
        label="Password"
        type="password"
        autoComplete="current-password"
        required
        slotProps={{ htmlInput: { maxLength: 128 } }}
      />
      <Button type="submit" variant="contained" size="large" loading={pending}>
        Masuk
      </Button>
    </Stack>
  );
}
