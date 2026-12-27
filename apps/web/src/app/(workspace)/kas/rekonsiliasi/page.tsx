import Link from '@mui/material/Link';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Rekonsiliasi bank' };

export default async function Page() {
  const user = await requireUser();
  if (!can(user, 'bank.read')) return <AccessDenied />;
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/bank-accounts', {
    params: { query: { page: 1, pageSize: 100 } },
  });
  if (!data) throw new Error('Gagal memuat rekening');
  return (
    <>
      <PageHeader title="Rekonsiliasi bank" />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Belum ada rekening. Tambahkan di Keuangan, Rekening bank dan kas."
        columns={[
          {
            header: 'Rekening',
            render: (row) => <Link href={`/kas/rekonsiliasi/${row.id}`}>{row.name}</Link>,
          },
          {
            header: 'Bank',
            render: (row) => [row.bankName, row.accountNo].filter(Boolean).join(' ') || 'Kas',
          },
          { header: 'Akun', render: (row) => `${row.account.code} ${row.account.name}` },
        ]}
      />
    </>
  );
}
