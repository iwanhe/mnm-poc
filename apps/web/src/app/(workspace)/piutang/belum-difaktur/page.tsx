import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import {
  type BillableDocument,
  BILLING_KINDS,
  invoiceGroupOf,
  isDue,
} from '@/features/receivables/types';
import { formatDate, formatRupiah, today } from '@/lib/format';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Belum ditagih' };

const PATHS = {
  DELIVERY: '/penjualan/pengiriman',
  PROGRESS: '/proyek/klaim',
  RETENTION: '/piutang/faktur',
};

export default async function Page() {
  const user = await requireUser();
  if (!can(user, 'receivable.read')) return <AccessDenied />;
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/billable-documents');
  if (!data) throw new Error('Gagal memuat yang belum ditagih');
  const now = today();
  const groups = new Map<string, BillableDocument[]>();
  for (const row of data) {
    const key = invoiceGroupOf(row);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return (
    <>
      <PageHeader title="Belum ditagih" />
      {groups.size === 0 && <Typography>Semua sudah ditagih ke customer.</Typography>}
      {[...groups].map(([key, rows]) => {
        const { kind, customer, businessUnit, contract } = rows[0]!;
        const total = rows.reduce((sum, { amount }) => sum + Number(amount), 0).toFixed(2);
        const project = kind === 'DELIVERY' ? '' : `, ${contract.docNo}`;
        const heading = `${BILLING_KINDS[kind]} ${customer.name}, ${businessUnit.name}${project}`;
        return (
          <section key={key}>
            <Stack
              direction="row"
              sx={{ mt: 3, mb: 1, gap: 1, flexWrap: 'wrap', justifyContent: 'space-between' }}
            >
              <Typography component="h2" variant="h6">
                {heading}: {formatRupiah(total)}
              </Typography>
              {can(user, 'receivable.manage') && rows.some((row) => isDue(row, now)) && (
                <Button
                  variant="outlined"
                  href={`/piutang/faktur/baru?grup=${encodeURIComponent(key)}`}
                  aria-label={`Buat faktur ${heading}`}
                >
                  Buat faktur
                </Button>
              )}
            </Stack>
            <DataTable
              rows={rows}
              rowKey={(row) => row.id}
              emptyText=""
              columns={[
                {
                  header: 'Dokumen',
                  render: (row) => <Link href={`${PATHS[kind]}/${row.id}`}>{row.docNo}</Link>,
                },
                {
                  header: kind === 'RETENTION' ? 'Bisa ditagih' : 'Disetujui customer',
                  render: (row) => billableText(row),
                },
                {
                  header: kind === 'DELIVERY' ? 'Sales Order' : 'Proyek',
                  render: (row) => row.contract.docNo,
                },
                {
                  header: kind === 'DELIVERY' ? 'PO customer' : 'Kontrak',
                  render: (row) => row.reference,
                },
                ...(kind === 'PROGRESS'
                  ? [
                      {
                        header: 'Retensi',
                        align: 'right' as const,
                        render: (row: BillableDocument) => formatRupiah(row.retentionAmount),
                      },
                    ]
                  : []),
                { header: 'Nilai', align: 'right', render: (row) => formatRupiah(row.amount) },
              ]}
            />
          </section>
        );
      })}
    </>
  );
}

const billableText = ({ billableFrom }: BillableDocument) =>
  billableFrom ? formatDate(billableFrom) : 'Setelah progres 100% dan masa pemeliharaan';
