import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { MonthEndPanel } from '@/features/finance/month-end-panel';
import { formatMonth } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Akhir bulan' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'finance.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const monthEnd = await loadDocument(
    api.GET('/api/v1/fiscal-periods/{id}/month-end', { params: { path: { id } } }),
  );
  return (
    <>
      <PageHeader title={`Akhir bulan ${formatMonth(monthEnd.month)}`} />
      {monthEnd.units.map((unit) => (
        <MonthEndPanel key={unit.businessUnit.id} periodId={id} unit={unit} />
      ))}
    </>
  );
}
