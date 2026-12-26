import Alert from '@mui/material/Alert';
import Container from '@mui/material/Container';
import Typography from '@mui/material/Typography';
import { api } from '@/lib/api';

export const dynamic = 'force-dynamic';

async function isApiReady(): Promise<boolean> {
  try {
    const { response } = await api.GET('/api/v1/health/ready', {
      signal: AbortSignal.timeout(3_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export default async function HomePage() {
  const ready = await isApiReady();

  return (
    <Container component="main" maxWidth="sm" sx={{ py: 8 }}>
      <Typography component="h1" variant="h4" gutterBottom>
        MBMS
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        Multisarana Business Management System
      </Typography>
      {ready ? (
        <Alert severity="success">API dan database terhubung.</Alert>
      ) : (
        <Alert severity="error">
          API atau database belum siap. Periksa log API, lalu muat ulang halaman ini.
        </Alert>
      )}
    </Container>
  );
}
