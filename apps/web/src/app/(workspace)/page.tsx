import Typography from '@mui/material/Typography';
import { requireUser } from '@/features/auth/current-user';
import { serverApi } from '@/lib/server-api';

export default async function HomePage() {
  const user = await requireUser();
  const api = await serverApi();
  const { data: businessUnits, response } = await api.GET('/api/v1/business-units');
  if (!businessUnits) throw new Error(`Gagal memuat Business Unit (HTTP ${response.status})`);

  return (
    <>
      <Typography component="h1" variant="h5" gutterBottom>
        Halo, {user.displayName}
      </Typography>
      <Typography>Role: {user.roles.map((role) => role.name).join(', ')}</Typography>
      {businessUnits.length > 0 && (
        <Typography>Business Unit: {businessUnits.map((unit) => unit.name).join(', ')}</Typography>
      )}
      <Typography color="text.secondary" sx={{ mt: 2 }}>
        Belum ada modul yang aktif. Master data menyusul di langkah berikutnya.
      </Typography>
    </>
  );
}
