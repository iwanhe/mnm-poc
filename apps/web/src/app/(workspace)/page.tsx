import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { can, requireUser } from '@/features/auth/current-user';
import { serverApi } from '@/lib/server-api';

export default async function HomePage() {
  const user = await requireUser();
  const api = await serverApi();
  const [units, inbox] = await Promise.all([
    can(user, 'master-data.read') ? api.GET('/api/v1/business-units/readable') : undefined,
    can(user, 'approval.decide') ? api.GET('/api/v1/approvals/inbox') : undefined,
  ]);
  if ((units && !units.data) || (inbox && !inbox.data)) throw new Error('Gagal memuat beranda');
  const waiting = inbox?.data?.length ?? 0;

  return (
    <>
      <Typography component="h1" variant="h5" gutterBottom>
        Halo, {user.displayName}
      </Typography>
      <Typography>Role: {user.roles.map((role) => role.name).join(', ')}</Typography>
      {units?.data && units.data.length > 0 && (
        <Typography>Business Unit: {units.data.map((unit) => unit.name).join(', ')}</Typography>
      )}
      {inbox && (
        <>
          <Typography sx={{ mt: 3, mb: 1 }}>
            {waiting > 0
              ? `${waiting} dokumen menunggu keputusan Anda.`
              : 'Tidak ada dokumen yang menunggu keputusan Anda.'}
          </Typography>
          {waiting > 0 && (
            <Button variant="contained" href="/approval">
              Buka Approval Inbox
            </Button>
          )}
        </>
      )}
    </>
  );
}
