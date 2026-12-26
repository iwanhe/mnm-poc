import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { PageHeader } from '@/components/page-header';
import { DocumentLink } from '@/features/approvals/document-link';
import { DecisionButtons } from '@/features/approvals/decision-buttons';
import { can, requireUser } from '@/features/auth/current-user';
import { formatDateTime, formatRupiah } from '@/lib/format';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Approval Inbox' };

export default async function ApprovalInboxPage() {
  if (!can(await requireUser(), 'approval.decide')) return <AccessDenied />;

  const api = await serverApi();
  const { data: items } = await api.GET('/api/v1/approvals/inbox');
  if (!items) throw new Error('Gagal memuat Approval Inbox');

  return (
    <>
      <PageHeader title="Approval Inbox" />
      <DataTable
        rows={items}
        rowKey={(item) => item.stepId}
        emptyText="Tidak ada dokumen yang menunggu keputusan Anda."
        columns={[
          {
            header: 'Dokumen',
            render: (item) => (
              <>
                <DocumentLink docType={item.docType} docId={item.docId} docNo={item.docNo} />
                <Typography variant="body2">{item.title}</Typography>
                {item.onBehalfOf && (
                  <Typography variant="body2" color="textSecondary">
                    Sebagai pengganti {item.onBehalfOf}
                  </Typography>
                )}
              </>
            ),
          },
          { header: 'BU', render: (item) => item.businessUnit ?? 'Semua BU' },
          { header: 'Nilai', render: (item) => (item.amount ? formatRupiah(item.amount) : '-') },
          { header: 'Pengaju', render: (item) => item.submittedBy },
          { header: 'Diajukan', render: (item) => formatDateTime(item.submittedAt) },
          { header: 'Tahap', render: (item) => `${item.level} dari ${item.totalLevels}` },
        ]}
        actions={(item) => (
          <DecisionButtons stepId={item.stepId} docNo={item.docNo} title={item.title} />
        )}
      />
    </>
  );
}
