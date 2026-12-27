import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { EstimateForm } from '@/features/projects/estimate-form';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Perkiraan sisa biaya' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const path = { params: { path: { id } } };
  const [project, forecast] = await Promise.all([
    loadDocument(api.GET('/api/v1/projects/{id}', path)),
    loadDocument(api.GET('/api/v1/projects/{id}/forecast', path)),
  ]);
  if (!forecast.canEstimate) redirect(`/proyek/${id}`);
  return (
    <>
      <PageHeader title={`Perkiraan sisa biaya ${project.projectNo}`} />
      <Typography sx={{ mb: 2 }}>
        Isi biaya yang masih akan keluar sampai pekerjaan selesai, di luar yang sudah dipakai,
        dipesan, atau direncanakan di Work Order.
      </Typography>
      <EstimateForm projectId={id} version={project.version} lines={forecast.lines} />
    </>
  );
}
