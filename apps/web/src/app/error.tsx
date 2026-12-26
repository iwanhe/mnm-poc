'use client';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <Container component="main" maxWidth="sm" sx={{ py: 8 }}>
      <Alert
        severity="error"
        action={
          <Button color="inherit" onClick={reset}>
            Coba lagi
          </Button>
        }
      >
        Halaman tidak bisa dimuat karena server sedang bermasalah.
      </Alert>
    </Container>
  );
}
