import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import type { PayableInvoice } from '@/features/payables/types';
import { formatDate, formatRupiah, today } from '@/lib/format';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Utang yang belum dibayar' };

export default async function Page() {
  const user = await requireUser();
  if (!can(user, 'payable.read')) return <AccessDenied />;
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/payable-invoices');
  if (!data) throw new Error('Gagal memuat utang');
  const now = today();
  const groups = new Map<string, PayableInvoice[]>();
  for (const row of data) {
    const key = `${row.vendor.id}/${row.businessUnit.id}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return (
    <>
      <PageHeader title="Utang yang belum dibayar" />
      {groups.size === 0 && (
        <Typography>Semua faktur sudah dibayar atau sedang diajukan.</Typography>
      )}
      {[...groups].map(([key, rows]) => {
        const { vendor, businessUnit } = rows[0]!;
        const total = rows.reduce((sum, { payable }) => sum + Number(payable), 0).toFixed(2);
        return (
          <section key={key}>
            <Stack
              direction="row"
              sx={{ mt: 3, mb: 1, gap: 1, flexWrap: 'wrap', justifyContent: 'space-between' }}
            >
              <Typography component="h2" variant="h6">
                {vendor.name}, {businessUnit.name}: {formatRupiah(total)}
              </Typography>
              {can(user, 'payable.manage') && (
                <Button
                  variant="outlined"
                  href={`/utang/pembayaran/baru?vendor=${vendor.id}&bu=${businessUnit.id}`}
                  aria-label={`Bayar ${vendor.name}, ${businessUnit.name}`}
                >
                  Bayar
                </Button>
              )}
            </Stack>
            <DataTable
              rows={rows}
              rowKey={(row) => row.id}
              emptyText=""
              columns={[
                {
                  header: 'Faktur',
                  render: (row) => <Link href={`/utang/faktur/${row.id}`}>{row.invoiceNo}</Link>,
                },
                { header: 'Faktur vendor', render: (row) => row.vendorInvoiceNo },
                {
                  header: 'Jatuh tempo',
                  render: (row) => (
                    <Typography
                      variant="body2"
                      {...(row.dueDate < now && { sx: { color: 'error.main' } })}
                    >
                      {formatDate(row.dueDate)}
                    </Typography>
                  ),
                },
                { header: 'Sisa', align: 'right', render: (row) => formatRupiah(row.payable) },
              ]}
            />
          </section>
        );
      })}
    </>
  );
}
