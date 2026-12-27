import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { InspectionForm } from '@/features/quality/inspection-form';
import { formatDecimal } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Hasil uji' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'inspection.create')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const path = { params: { path: { id } } };
  const [lot, quality] = await Promise.all([
    loadDocument(api.GET('/api/v1/lots/{id}', path)),
    loadDocument(api.GET('/api/v1/lots/{id}/inspections', path)),
  ]);
  if (!quality.commands.includes('inspect')) redirect(`/stok/lot/${id}`);

  const { data } = await api.GET('/api/v1/stock-balances', {
    params: { query: { itemId: lot.item.id, search: lot.lotNo, page: 1, pageSize: 100 } },
  });
  // Sampel hasil produksi tidak mengurangi stok.
  const balances = quality.produced
    ? []
    : (data?.items ?? [])
        .filter((row) => row.lot?.id === id && !row.owner && Number(row.qtyOnHand) > 0)
        .map((row) => ({
          value: row.id,
          label: `${row.location.name}, ${formatDecimal(row.qtyOnHand)} ${row.item.uom}`,
        }));
  return (
    <>
      <PageHeader title={`Hasil uji lot ${lot.lotNo}`} />
      <InspectionForm
        lot={lot}
        spec={quality.spec}
        balances={balances}
        departments={await loadOptions.myDepartments(api)}
      />
    </>
  );
}
