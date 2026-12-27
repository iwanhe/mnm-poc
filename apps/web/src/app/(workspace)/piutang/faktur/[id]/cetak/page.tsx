import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { FactList } from '@/components/fact-list';
import { can, requireUser } from '@/features/auth/current-user';
import { PrintButton } from '@/features/sales/delivery-actions';
import { formatDate, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Cetak faktur' };

const cell = { border: 1, borderColor: 'grey.500', p: 0.75, textAlign: 'left' } as const;

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'receivable.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const invoice = await loadDocument(
    api.GET('/api/v1/customer-invoices/{id}', { params: { path: { id } } }),
  );
  const { vat } = invoice;
  const totals = [
    ['Nilai sebelum pajak', invoice.netAmount],
    ...(vat ? [[vat.rate.name, vat.amount]] : []),
    ['Harus dibayar', invoice.totalAmount],
  ];
  return (
    <>
      <PrintButton />
      <Typography component="h1" variant="h5" sx={{ my: 2 }}>
        Faktur {invoice.invoiceNo}
        {invoice.status === 'CANCELLED' && ' (dibatalkan)'}
      </Typography>
      <FactList
        facts={[
          ['Kepada', invoice.customer.name],
          ['Tanggal', formatDate(invoice.invoiceDate)],
          ['Jatuh tempo', `${formatDate(invoice.dueDate)}, ${invoice.paymentTerm.name}`],
          ['Faktur pajak', invoice.taxInvoiceNo ?? '-'],
          ...(invoice.project ? [['Proyek', invoice.project.docNo] as const] : []),
        ]}
      />
      <Box sx={{ overflowX: 'auto', mt: 2 }}>
        <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              {['No', 'Dokumen', 'Uraian', 'Qty', 'Harga', 'Nilai'].map((header) => (
                <Box key={header} component="th" sx={cell}>
                  {header}
                </Box>
              ))}
            </tr>
          </thead>
          <tbody>
            {invoice.lines.map((line, index) => (
              <tr key={index}>
                {[
                  index + 1,
                  line.source.docNo,
                  line.description,
                  line.qty ? `${formatDecimal(line.qty)} ${line.uom}` : '-',
                  line.unitPrice ? formatRupiah(line.unitPrice) : '-',
                  formatRupiah(line.amount),
                ].map((value, column) => (
                  <Box key={column} component="td" sx={cell}>
                    {value}
                  </Box>
                ))}
              </tr>
            ))}
            {totals.map(([label, amount]) => (
              <tr key={label}>
                <Box component="td" colSpan={5} sx={{ ...cell, textAlign: 'right' }}>
                  {label}
                </Box>
                <Box component="td" sx={cell}>
                  {formatRupiah(amount!)}
                </Box>
              </tr>
            ))}
          </tbody>
        </Box>
      </Box>
    </>
  );
}
