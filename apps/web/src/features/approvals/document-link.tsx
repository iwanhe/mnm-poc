import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';

/** Halaman setiap jenis dokumen. Daftarkan di sini saat modulnya dibuat. */
const PATHS: Record<string, string> = {
  IR: '/request-item',
  CR: '/request-customer',
  IQ: '/permintaan-barang',
  TL: '/pinjam-tools',
  SC: '/stok/opname',
  PR: '/pembelian/pr',
  PO: '/pembelian/po',
  RC: '/produksi/recipe',
  JO: '/produksi/job',
  XM: '/produksi/tambah-material',
  RO: '/produksi/job',
  BG: '/proyek/anggaran',
  PC: '/proyek/klaim',
  VI: '/utang/faktur',
  VP: '/utang/pembayaran',
  CN: '/piutang/nota-kredit',
  MJ: '/keuangan/jurnal-manual',
  FP: '/keuangan/periode',
  CS: '/penjualan/so',
  QT: '/penjualan/quotation',
  PL: '/penjualan/harga',
};

export function DocumentLink(props: { docType: string; docId: string; docNo: string }) {
  const { docType, docId, docNo } = props;
  const path = PATHS[docType];
  return (
    <Typography variant="body2" sx={{ fontWeight: 600 }}>
      {path ? <Link href={`${path}/${docId}`}>{docNo}</Link> : docNo}
    </Typography>
  );
}
