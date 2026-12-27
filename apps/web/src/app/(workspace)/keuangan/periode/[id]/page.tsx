import Box from '@mui/material/Box';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DocumentActions } from '@/components/document-actions';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { ApprovalPanel } from '@/features/approvals/approval-panel';
import { can, requireUser } from '@/features/auth/current-user';
import { ClosingChecklist } from '@/features/finance/closing-checklist';
import { MonthEndPanel } from '@/features/finance/month-end-panel';
import { PeriodActions } from '@/features/finance/period-actions';
import { formatMonth } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Akhir bulan' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'finance.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const path = { params: { path: { id } } };
  const [closing, monthEnd] = await Promise.all([
    loadDocument(api.GET('/api/v1/fiscal-periods/{id}/closing', path)),
    loadDocument(api.GET('/api/v1/fiscal-periods/{id}/month-end', path)),
  ]);
  const month = formatMonth(closing.month);
  return (
    <>
      <PageHeader
        title={`Akhir bulan ${month}`}
        action={
          <DocumentActions>
            <PeriodActions closing={closing} />
          </DocumentActions>
        }
      />
      <FactList
        facts={[
          ['Status', closing.status === 'OPEN' ? 'Terbuka' : 'Ditutup'],
          ...(closing.reopenReason ? [['Minta dibuka lagi', closing.reopenReason] as const] : []),
        ]}
      />
      {closing.approvals.length > 0 && (
        <Box sx={{ mt: 2 }}>
          <ApprovalPanel
            docNo={month}
            title={`Buka kembali ${month}`}
            approvals={closing.approvals}
            decidableStepId={closing.decidableStepId}
          />
        </Box>
      )}
      {monthEnd.units.map((unit) => (
        <MonthEndPanel key={unit.businessUnit.id} periodId={id} unit={unit} />
      ))}
      {closing.status === 'OPEN' && <ClosingChecklist closing={closing} />}
    </>
  );
}
