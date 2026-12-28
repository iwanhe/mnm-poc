import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { requireUser } from '@/features/auth/current-user';
import { ContractAmountsForm } from '@/features/projects/contract-amounts-form';
import { formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Nilai kontrak per pekerjaan' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const api = await serverApi();
  const path = { params: { path: { id } } };
  const [project, progress] = await Promise.all([
    loadDocument(api.GET('/api/v1/projects/{id}', path)),
    loadDocument(api.GET('/api/v1/projects/{id}/progress', path)),
  ]);
  if (!progress.canSetAmounts) redirect(`/proyek/${id}`);
  return (
    <>
      <PageHeader title={`Nilai kontrak per pekerjaan ${project.projectNo}`} />
      <Typography sx={{ mb: 2 }}>
        Jumlahnya harus sama dengan nilai kontrak, {formatRupiah(progress.contractValue)}.{' '}
        {progress.lines.some(({ claimed }) => claimed)
          ? 'Yang sudah pernah diklaim tidak bisa diubah. Masukkan tambahannya ke pekerjaan lain, atau tambahkan dulu pekerjaan baru.'
          : 'Setelah ada klaim progres, pembagian ini tidak bisa diubah.'}
      </Typography>
      <ContractAmountsForm projectId={id} version={project.version} lines={progress.lines} />
    </>
  );
}
