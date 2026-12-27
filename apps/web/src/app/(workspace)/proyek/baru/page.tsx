import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { ProjectForm } from '@/features/projects/project-form';
import { formatRupiah } from '@/lib/format';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Proyek baru' };

export default async function Page() {
  const user = await requireUser();
  if (!can(user, 'project.manage')) return <AccessDenied />;
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/projects/sources');
  if (!data) throw new Error('Gagal memuat quotation');
  return (
    <>
      <PageHeader title="Proyek baru" />
      {data.length > 0 ? (
        <ProjectForm
          quotations={data.map((row) => ({
            value: row.id,
            label: `${row.quotationNo} - ${row.customer}, ${row.description} (${formatRupiah(row.amount)})`,
          }))}
        />
      ) : (
        <Typography>
          Belum ada quotation Engineering yang diterima customer dan belum dikerjakan.
        </Typography>
      )}
    </>
  );
}
