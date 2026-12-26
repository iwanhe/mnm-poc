import Typography from '@mui/material/Typography';
import { requireUser } from '@/features/auth/current-user';

export default async function HomePage() {
  const user = await requireUser();

  return (
    <>
      <Typography component="h1" variant="h5" gutterBottom>
        Halo, {user.displayName}
      </Typography>
      <Typography color="text.secondary">
        Belum ada modul yang aktif. Master data menyusul di langkah berikutnya.
      </Typography>
    </>
  );
}
