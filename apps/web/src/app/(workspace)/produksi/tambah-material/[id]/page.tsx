import Link from '@mui/material/Link';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DocumentActions } from '@/components/document-actions';
import { DocumentChip } from '@/components/document-chip';
import { DocumentLayout } from '@/components/document-layout';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { ApprovalPanel } from '@/features/approvals/approval-panel';
import { can, requireUser } from '@/features/auth/current-user';
import { WithdrawAdditionButton } from '@/features/production/material-actions';
import { ADDITION_STATUSES } from '@/features/production/types';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { formatDateTime, formatDecimal } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Tambahan material' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'job.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const addition = await loadDocument(
    api.GET('/api/v1/material-additions/{id}', { params: { path: { id } } }),
  );
  return (
    <>
      <PageHeader
        title={addition.additionNo}
        action={
          <DocumentActions>
            {addition.withdrawable && (
              <WithdrawAdditionButton id={id} additionNo={addition.additionNo} />
            )}
          </DocumentActions>
        }
      />
      <DocumentLayout
        side={
          <ApprovalPanel
            docNo={addition.additionNo}
            title={addition.item.name}
            approvals={addition.approvals}
            decidableStepId={addition.decidableStepId}
          />
        }
      >
        <FactList
          facts={[
            [
              'Status',
              <DocumentChip key="status" status={addition.status} labels={ADDITION_STATUSES} />,
            ],
            [
              'Job',
              <Link key="job" href={`/produksi/job/${addition.job.id}`}>
                {addition.job.docNo}
              </Link>,
            ],
            ['Item', <ItemCell key="item" item={addition.item} />],
            ['Tambahan', `${formatDecimal(addition.qty)} ${addition.item.uom}`],
            ['Alasan', addition.reason],
            ['Diajukan', `${addition.requestedBy}, ${formatDateTime(addition.createdAt)}`],
          ]}
        />
      </DocumentLayout>
    </>
  );
}
