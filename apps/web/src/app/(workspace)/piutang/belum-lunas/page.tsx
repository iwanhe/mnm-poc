import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import type { ReceivableInvoice } from '@/features/receivables/types';
import { formatDate, formatRupiah, today } from '@/lib/format';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Faktur belum lunas' };

export default async function Page() {
  const user = await requireUser();
  if (!can(user, 'receivable.read')) return <AccessDenied />;
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/receivable-invoices');
  if (!data) throw new Error('Gagal memuat piutang');
  const now = today();
  const groups = new Map<string, ReceivableInvoice[]>();
  for (const row of data) {
    const key = `${row.customer.id}/${row.businessUnit.id}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return (
    <>
      <PageHeader title="Faktur belum lunas" />
      {groups.size === 0 && <Typography>Semua faktur customer sudah lunas.</Typography>}
      {[...groups].map(([key, rows]) => {
        const { customer, businessUnit } = rows[0]!;
        const total = rows
          .reduce((sum, { outstanding }) => sum + Number(outstanding), 0)
          .toFixed(2);
        return (
          <section key={key}>
            <Stack
              direction="row"
              sx={{ mt: 3, mb: 1, gap: 1, flexWrap: 'wrap', justifyContent: 'space-between' }}
            >
              <Typography component="h2" variant="h6">
                {customer.name}, {businessUnit.name}: {formatRupiah(total)}
              </Typography>
              {can(user, 'receivable.manage') && (
                <Button
                  variant="outlined"
                  href={`/piutang/penerimaan/baru?customer=${customer.id}&bu=${businessUnit.id}`}
                  aria-label={`Catat penerimaan ${customer.name}, ${businessUnit.name}`}
                >
                  Catat penerimaan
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
                  render: (row) => <Link href={`/piutang/faktur/${row.id}`}>{row.invoiceNo}</Link>,
                },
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
                { header: 'Sisa', align: 'right', render: (row) => formatRupiah(row.outstanding) },
              ]}
            />
          </section>
        );
      })}
    </>
  );
}
