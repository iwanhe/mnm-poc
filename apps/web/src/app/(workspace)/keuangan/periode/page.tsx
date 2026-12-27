import Chip from '@mui/material/Chip';
import Link from '@mui/material/Link';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { FiscalYearForm, PeriodActions } from '@/features/finance/period-actions';
import { formatMonth, today } from '@/lib/format';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Periode akuntansi' };

export default async function Page() {
  const user = await requireUser();
  if (!can(user, 'finance.read')) return <AccessDenied />;

  const api = await serverApi();
  const { data } = await api.GET('/api/v1/fiscal-periods');
  if (!data) throw new Error('Gagal memuat periode');
  const canManage = can(user, 'finance-setup.manage');
  const latest = data[0]?.month;
  const next = latest ? Number(latest.slice(0, 4)) + 1 : Number(today().slice(0, 4));

  return (
    <>
      <PageHeader title="Periode akuntansi" action={canManage && <FiscalYearForm next={next} />} />
      <DataTable
        rows={data}
        rowKey={(row) => row.id}
        emptyText="Belum ada periode. Transaksi stok baru bisa dicatat setelah tahunnya dibuka."
        columns={[
          {
            header: 'Periode',
            render: (row) => (
              <Link href={`/keuangan/periode/${row.id}`}>{formatMonth(row.month)}</Link>
            ),
          },
          { header: 'Jumlah jurnal', render: (row) => row.journalCount },
          {
            header: 'Status',
            render: (row) => (
              <Chip
                size="small"
                variant="outlined"
                label={row.status === 'OPEN' ? 'Terbuka' : 'Ditutup'}
                color={row.status === 'OPEN' ? 'success' : 'default'}
              />
            ),
          },
        ]}
        actions={canManage ? (row) => <PeriodActions period={row} /> : undefined}
      />
    </>
  );
}
