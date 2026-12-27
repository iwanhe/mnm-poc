import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import type { UnbilledReceipt } from '@/features/payables/types';
import { formatDate, formatDecimal, formatRupiah } from '@/lib/format';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Penerimaan belum difaktur' };

export default async function Page() {
  const user = await requireUser();
  if (!can(user, 'payable.read')) return <AccessDenied />;
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/unbilled-receipts');
  if (!data) throw new Error('Gagal memuat penerimaan');
  const groups = new Map<string, UnbilledReceipt[]>();
  for (const row of data) {
    const key = `${row.vendor.id}/${row.businessUnit.id}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return (
    <>
      <PageHeader title="Penerimaan belum difaktur" />
      {groups.size === 0 && <Typography>Semua penerimaan sudah difaktur vendor.</Typography>}
      {[...groups].map(([key, rows]) => {
        const { vendor, businessUnit } = rows[0]!;
        const total = rows.reduce((sum, { amount }) => sum + Number(amount), 0).toFixed(2);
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
                  href={`/utang/faktur/baru?vendor=${vendor.id}&bu=${businessUnit.id}`}
                  aria-label={`Catat faktur ${vendor.name}, ${businessUnit.name}`}
                >
                  Catat faktur
                </Button>
              )}
            </Stack>
            <DataTable
              rows={rows}
              rowKey={(row) => row.id}
              emptyText=""
              columns={[
                {
                  header: 'Penerimaan',
                  render: (row) => (
                    <>
                      {row.receiptNo}
                      <Typography variant="body2" color="textSecondary">
                        {formatDate(row.receiptDate)}, {row.reference}
                      </Typography>
                    </>
                  ),
                },
                { header: 'PO', render: (row) => row.order.docNo },
                {
                  header: 'Barang atau jasa',
                  render: (row) => `${row.item.code} ${row.item.name}`,
                },
                {
                  header: 'Belum difaktur',
                  align: 'right',
                  render: (row) => `${formatDecimal(row.qty)} ${row.item.uom}`,
                },
                { header: 'Nilai', align: 'right', render: (row) => formatRupiah(row.amount) },
              ]}
            />
          </section>
        );
      })}
    </>
  );
}
