import Alert from '@mui/material/Alert';
import Link from '@mui/material/Link';

export function NoLines() {
  return (
    <Alert severity="info">
      Centang dulu barangnya di <Link href="/pembelian/kebutuhan">Kebutuhan pembelian</Link>. Barang
      yang sudah dipesan tidak bisa dipilih lagi.
    </Alert>
  );
}
