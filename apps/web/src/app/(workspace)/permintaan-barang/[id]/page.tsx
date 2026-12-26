import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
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
import {
  IssueRequestActions,
  OldPartButton,
  ReverseIssueButton,
} from '@/features/requests/issue-request-actions';
import { ISSUE_REQUEST_STATUSES } from '@/features/requests/types';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { formatDate, formatDateTime, formatDecimal } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Permintaan barang' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'goods-request.read')) return <AccessDenied />;

  const { id } = await params;
  const api = await serverApi();
  const request = await loadDocument(
    api.GET('/api/v1/issue-requests/{id}', { params: { path: { id } } }),
  );
  const { commands, issues } = request;
  const oldPartPlaces = commands.includes('return-old-part')
    ? await loadOptions.places(api, { warehouseId: request.warehouse.id, type: 'SPAREPART_2ND' })
    : undefined;

  return (
    <>
      <PageHeader
        title={request.requestNo}
        action={
          <DocumentActions>
            {commands.includes('update') && (
              <Button variant="outlined" href={`/permintaan-barang/${id}/ubah`}>
                Ubah
              </Button>
            )}
            <IssueRequestActions request={request} />
            {commands.includes('issue') && (
              <Button variant="contained" href={`/permintaan-barang/${id}/keluarkan`}>
                Keluarkan barang
              </Button>
            )}
          </DocumentActions>
        }
      />
      <DocumentLayout
        side={
          <ApprovalPanel
            docNo={request.requestNo}
            title={request.purpose}
            approvals={request.approvals}
            decidableStepId={request.decidableStepId}
          />
        }
      >
        <FactList
          facts={[
            [
              'Status',
              <DocumentChip key="status" status={request.status} labels={ISSUE_REQUEST_STATUSES} />,
            ],
            ['Departemen', request.department.name],
            ['Gudang', request.warehouse.name],
            ['Keperluan', request.purpose],
            ['Tanggal kebutuhan', request.needDate ? formatDate(request.needDate) : '-'],
            ['Pengaju', `${request.requestedBy}, ${formatDateTime(request.createdAt)}`],
          ]}
        />
        <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
          Barang yang diminta
        </Typography>
        <DataTable
          rows={request.lines}
          rowKey={(line) => line.id}
          emptyText=""
          columns={[
            {
              header: 'Item',
              render: (line) => (
                <>
                  <ItemCell item={line.item} />
                  {line.notes && (
                    <Typography variant="body2" color="textSecondary">
                      {line.notes}
                    </Typography>
                  )}
                </>
              ),
            },
            {
              header: 'Diminta',
              align: 'right',
              render: (line) => `${formatDecimal(line.qtyRequested)} ${line.item.uom}`,
            },
            {
              header: 'Dikeluarkan',
              align: 'right',
              render: (line) => formatDecimal(line.qtyIssued),
            },
            {
              header: 'Bekas diterima',
              align: 'right',
              render: (line) => (line.oldPartReturn ? formatDecimal(line.qtyOldReturned) : '-'),
            },
          ]}
          actions={
            oldPartPlaces &&
            ((line) =>
              line.oldPartReturn &&
              line.qtyOldReturned !== line.qtyIssued && (
                <OldPartButton request={request} line={line} places={oldPartPlaces} />
              ))
          }
        />
        {issues.length > 0 && (
          <>
            <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
              Pengeluaran
            </Typography>
            <DataTable
              rows={issues}
              rowKey={(issue) => issue.id}
              emptyText=""
              columns={[
                { header: 'Nomor', render: (issue) => issue.txnNo },
                { header: 'Tanggal', render: (issue) => formatDate(issue.txnDate) },
                { header: 'Item', render: (issue) => <ItemCell item={issue.item} /> },
                {
                  header: 'Qty',
                  align: 'right',
                  render: (issue) => `${formatDecimal(issue.qty)} ${issue.item.uom}`,
                },
              ]}
              actions={
                commands.includes('reverse-issue')
                  ? (issue) => <ReverseIssueButton request={request} issue={issue} />
                  : undefined
              }
            />
          </>
        )}
      </DocumentLayout>
    </>
  );
}
