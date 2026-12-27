import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { NOT_RECEIVING } from '@/features/production/places';
import { ReportForm } from '@/features/production/report-form';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Laporan produksi' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'production-report.create')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const production = await loadDocument(
    api.GET('/api/v1/jobs/{id}/production', { params: { path: { id } } }),
  );
  const [places, uoms] = await Promise.all([
    loadOptions.places(api, { warehouseId: production.warehouseId }, NOT_RECEIVING),
    loadOptions.uoms(api),
  ]);
  return (
    <>
      <PageHeader title={`Laporan produksi Job ${production.job.docNo}`} />
      <ReportForm production={production} places={places} uoms={uoms} />
    </>
  );
}
