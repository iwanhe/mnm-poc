import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Laporan' };

export default async function Page() {
  const user = await requireUser();
  if (!can(user, 'report.read')) return <AccessDenied />;
  const { data } = await (await serverApi()).GET('/api/v1/reports');
  if (!data) throw new Error('Gagal memuat daftar laporan');
  return (
    <>
      <PageHeader title="Laporan" />
      <DataTable
        rows={data}
        rowKey={(row) => row.key}
        emptyText="Belum ada laporan untuk role Anda."
        columns={[
          {
            header: 'Laporan',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`/laporan/${row.key}`}>{row.title}</Link>
              </Typography>
            ),
          },
          { header: 'Isi', render: (row) => row.description },
        ]}
      />
    </>
  );
}
