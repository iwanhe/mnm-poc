import Alert from '@mui/material/Alert';

export function AccessDenied() {
  return <Alert severity="warning">Anda tidak punya hak untuk membuka halaman ini.</Alert>;
}
