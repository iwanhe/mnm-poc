import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { RequisitionForm } from '@/features/purchasing/requisition-form';
import { NoDepartment } from '@/features/requests/no-department';
import { subtractDecimal } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Purchase Requisition baru' };

interface Props {
  searchParams: Promise<{ job?: string; proyek?: string; pekerjaan?: string }>;
}

export default async function Page({ searchParams }: Props) {
  const user = await requireUser();
  if (!can(user, 'purchase-requisition.create')) return <AccessDenied />;
  const api = await serverApi();
  const [departments, warehouses] = await Promise.all([
    loadOptions.myDepartments(api),
    loadOptions.warehouses(api),
  ]);
  const { job: jobId, proyek, pekerjaan } = await searchParams;
  const forJob = jobId ? await shortageOf(api, jobId) : undefined;
  const forWork = proyek && pekerjaan ? await workOf(api, proyek, pekerjaan) : undefined;
  return (
    <>
      <PageHeader title="Purchase Requisition baru" />
      {departments.length === 0 ? (
        <NoDepartment />
      ) : (
        <RequisitionForm
          {...(forJob && { forJob })}
          {...(forWork && { forWork })}
          departments={departments}
          warehouses={warehouses}
        />
      )}
    </>
  );
}

async function workOf(api: Awaited<ReturnType<typeof serverApi>>, id: string, wbsId: string) {
  const project = await loadDocument(
    api.GET('/api/v1/projects/{id}', { params: { path: { id } } }),
  );
  const wbs = project.wbs.find((row) => row.id === wbsId);
  return wbs && { wbsId, label: `${project.projectNo} ${wbs.code} ${wbs.name}` };
}

/** Kekurangan material Job yang dibeli dan belum diminta. */
async function shortageOf(api: Awaited<ReturnType<typeof serverApi>>, id: string) {
  const params = { path: { id } };
  const [job, materials] = await Promise.all([
    loadDocument(api.GET('/api/v1/jobs/{id}', { params })),
    loadDocument(api.GET('/api/v1/jobs/{id}/materials', { params })),
  ]);
  return {
    id,
    jobNo: job.jobNo,
    warehouseId: materials.warehouseId,
    needDate: job.dueDate,
    lines: materials.needs
      .filter(({ madeBy }) => !madeBy)
      .map(({ item, qtyShort, qtyRequested }) => ({
        item,
        qty: subtractDecimal(qtyShort, qtyRequested),
      }))
      .filter(({ qty }) => Number(qty) > 0),
  };
}
