import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { DocumentActions } from '@/components/document-actions';
import { DocumentChip } from '@/components/document-chip';
import { DocumentLayout } from '@/components/document-layout';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { ApprovalPanel } from '@/features/approvals/approval-panel';
import { can, requireUser } from '@/features/auth/current-user';
import { ToolLoanActions } from '@/features/requests/tool-loan-actions';
import { TOOL_LOAN_STATUSES } from '@/features/requests/types';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { formatDate, formatDecimal } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Peminjaman tools' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'goods-request.read')) return <AccessDenied />;

  const { id } = await params;
  const api = await serverApi();
  const loan = await loadDocument(api.GET('/api/v1/tool-loans/{id}', { params: { path: { id } } }));

  return (
    <>
      <PageHeader
        title={loan.loanNo}
        action={
          <DocumentActions>
            {loan.commands.includes('update') && (
              <Button variant="outlined" href={`/pinjam-tools/${id}/ubah`}>
                Ubah
              </Button>
            )}
            <ToolLoanActions loan={loan} />
          </DocumentActions>
        }
      />
      <DocumentLayout
        side={
          <ApprovalPanel
            docNo={loan.loanNo}
            title={loan.lines.map((line) => line.balance.item.name).join(', ')}
            approvals={loan.approvals}
            decidableStepId={loan.decidableStepId}
          />
        }
      >
        <FactList
          facts={[
            [
              'Status',
              <DocumentChip key="status" status={loan.status} labels={TOOL_LOAN_STATUSES} />,
            ],
            ['Departemen', loan.department.name],
            ['Peminjam', loan.borrowerName],
            ['Lokasi asal', loan.fromLocation.name],
            [
              'Rencana kembali',
              `${formatDate(loan.plannedReturnDate)}${loan.overdue ? ' (terlambat)' : ''}`,
            ],
            ...(loan.actualReturnDate
              ? [
                  ['Dikembalikan', formatDate(loan.actualReturnDate)] as const,
                  ['Catatan kembali', loan.returnNote ?? '-'] as const,
                ]
              : []),
            ['Pengaju', loan.requestedBy],
          ]}
        />
        <Box sx={{ mt: 3 }}>
          <DataTable
            rows={loan.lines}
            rowKey={(line) => line.balance.id}
            emptyText=""
            columns={[
              { header: 'Tools', render: (line) => <ItemCell item={line.balance.item} /> },
              { header: 'Lot', render: (line) => line.balance.lot?.lotNo ?? '-' },
              { header: 'Kondisi', render: (line) => line.conditionNote ?? '-' },
              {
                header: 'Qty',
                align: 'right',
                render: (line) => `${formatDecimal(line.qty)} ${line.balance.item.uom}`,
              },
            ]}
          />
        </Box>
      </DocumentLayout>
    </>
  );
}
