import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/features/auth/current-user';
import { LoginForm } from '@/features/auth/login-form';

export const metadata: Metadata = { title: 'Masuk' };

export default async function LoginPage() {
  if (await getCurrentUser()) redirect('/');

  return (
    <>
      <Typography component="h1" variant="h4">
        MBMS
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 4 }}>
        Masuk dengan akun yang dibuat admin
      </Typography>
      <LoginForm />
    </>
  );
}
