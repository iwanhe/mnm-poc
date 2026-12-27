import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { WorkOrderForm } from '@/features/projects/work-order-form';
import { first, type RawParams } from '@/lib/list-params';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Work Order baru' };

/** `?pekerjaan=` membatasi pilihannya ke satu pekerjaan. */
export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'work-order.manage')) return <AccessDenied />;
  const wanted = first((await searchParams).pekerjaan);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/projects', {
    params: { query: { status: 'ACTIVE', page: 1, pageSize: 100 } },
  });
  if (!data) throw new Error('Gagal memuat proyek');
  const [workCenters, ...projects] = await Promise.all([
    loadOptions.workCenters(api),
    ...data.items.map(({ id }) =>
      loadDocument(api.GET('/api/v1/projects/{id}', { params: { path: { id } } })),
    ),
  ]);
  const units = new Set(projects.map(({ businessUnit }) => businessUnit.id));
  const works = projects.flatMap(({ projectNo, wbs }) =>
    wbs
      .filter(({ leaf, id }) => leaf && (!wanted || id === wanted))
      .map(({ id, code, name }) => ({ value: id, label: `${projectNo} ${code} ${name}` })),
  );
  return (
    <>
      <PageHeader title="Work Order baru" />
      {works.length > 0 ? (
        <WorkOrderForm
          works={works}
          workCenters={workCenters.filter(({ businessUnitId }) => units.has(businessUnitId))}
        />
      ) : (
        <Typography>Belum ada proyek berjalan dengan pekerjaan yang bisa dipilih.</Typography>
      )}
    </>
  );
}
