import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ChangePasswordForm } from '@/features/auth/change-password-form';
import { getCurrentUser } from '@/features/auth/current-user';

export const metadata: Metadata = { title: 'Ganti password' };

export default async function ChangePasswordPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  return (
    <>
      <Typography component="h1" variant="h5">
        Ganti password
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 4 }}>
        {user.mustChangePassword
          ? 'Password Anda masih sementara. Buat password sendiri untuk melanjutkan.'
          : 'Setelah disimpan, perangkat lain harus masuk lagi.'}
      </Typography>
      <ChangePasswordForm username={user.username} />
      {!user.mustChangePassword && (
        <Button href="/" fullWidth sx={{ mt: 2 }}>
          Batal
        </Button>
      )}
    </>
  );
}
