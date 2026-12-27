import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { FactList } from '@/components/fact-list';
import { can, requireUser } from '@/features/auth/current-user';
import { PrintButton } from '@/features/sales/delivery-actions';
import { formatDate, formatDecimal } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Cetak surat jalan' };

const cell = { border: 1, borderColor: 'grey.500', p: 0.75, textAlign: 'left' } as const;

/** Tanpa harga, karena dibawa sopir dan ditandatangani penerima. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'delivery.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const delivery = await loadDocument(
    api.GET('/api/v1/deliveries/{id}', { params: { path: { id } } }),
  );
  return (
    <>
      <PrintButton />
      <Typography component="h1" variant="h5" sx={{ my: 2 }}>
        Surat jalan {delivery.deliveryNo}
        {delivery.status === 'DRAFT' && ' (draft)'}
        {delivery.status === 'CANCELLED' && ' (dibatalkan)'}
      </Typography>
      <FactList
        facts={[
          ['Kepada', delivery.customer.name],
          ['PO customer', delivery.customerPo],
          ['Sales Order', delivery.order.docNo],
          ['Tanggal berangkat', delivery.shipDate ? formatDate(delivery.shipDate) : '-'],
          ['Kendaraan', delivery.vehicle ?? '-'],
          ['Catatan', delivery.notes ?? '-'],
        ]}
      />
      <Box sx={{ overflowX: 'auto', mt: 2 }}>
        <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              {['No', 'Barang atau jasa', 'Lot', 'Dikirim', 'Diterima'].map((header) => (
                <Box key={header} component="th" sx={cell}>
                  {header}
                </Box>
              ))}
            </tr>
          </thead>
          <tbody>
            {delivery.lines.map((line, index) => (
              <tr key={line.id}>
                <Box component="td" sx={cell}>
                  {index + 1}
                </Box>
                <Box component="td" sx={cell}>
                  {line.description}
                  {line.itemCode && ` (${line.itemCode})`}
                </Box>
                <Box component="td" sx={cell}>
                  {line.lotNo ?? '-'}
                </Box>
                <Box component="td" sx={cell}>
                  {formatDecimal(line.qty)} {line.uom}
                </Box>
                <Box component="td" sx={cell}>
                  {line.qtyAccepted && `${formatDecimal(line.qtyAccepted)} ${line.uom}`}
                </Box>
              </tr>
            ))}
          </tbody>
        </Box>
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 2, mt: 4 }}>
        {['Gudang', 'Sopir', 'Penerima'].map((role) => (
          <Box key={role} sx={{ textAlign: 'center' }}>
            <Typography variant="body2">{role}</Typography>
            <Box sx={{ height: 72, borderBottom: 1 }} />
            <Typography variant="caption">Nama, tanggal, dan tanda tangan</Typography>
          </Box>
        ))}
      </Box>
    </>
  );
}
