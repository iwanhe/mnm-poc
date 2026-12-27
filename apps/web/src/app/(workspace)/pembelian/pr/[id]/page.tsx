import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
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
import { WbsLink } from '@/features/projects/wbs-link';
import { RequisitionActions } from '@/features/purchasing/requisition-actions';
import { REQUISITION_STATUSES } from '@/features/purchasing/types';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { formatDate, formatDateTime, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Purchase Requisition' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'purchase-requisition.read')) return <AccessDenied />;

  const { id } = await params;
  const api = await serverApi();
  const requisition = await loadDocument(
    api.GET('/api/v1/purchase-requisitions/{id}', { params: { path: { id } } }),
  );

  return (
    <>
      <PageHeader
        title={requisition.prNo}
        action={
          <DocumentActions>
            {requisition.commands.includes('update') && (
              <Button variant="outlined" href={`/pembelian/pr/${id}/ubah`}>
                Ubah
              </Button>
            )}
            <RequisitionActions requisition={requisition} />
          </DocumentActions>
        }
      />
      <DocumentLayout
        side={
          <ApprovalPanel
            docNo={requisition.prNo}
            title={requisition.purpose}
            approvals={requisition.approvals}
            decidableStepId={requisition.decidableStepId}
          />
        }
      >
        <FactList
          facts={[
            [
              'Status',
              <DocumentChip
                key="status"
                status={requisition.status}
                labels={REQUISITION_STATUSES}
              />,
            ],
            ['Departemen', requisition.department.name],
            ['Gudang penerima', requisition.warehouse.name],
            ['Keperluan', requisition.purpose],
            ...(requisition.job
              ? [
                  [
                    'Job',
                    can(user, 'job.read') ? (
                      <Link key="job" href={`/produksi/job/${requisition.job.id}`}>
                        {requisition.job.docNo}
                      </Link>
                    ) : (
                      requisition.job.docNo
                    ),
                  ] as const,
                ]
              : []),
            ...(requisition.wbs
              ? [
                  [
                    'Proyek',
                    <WbsLink key="wbs" wbs={requisition.wbs} linked={can(user, 'project.read')} />,
                  ] as const,
                ]
              : []),
            ['Tanggal kebutuhan', formatDate(requisition.needDate)],
            ['Pengaju', `${requisition.requestedBy}, ${formatDateTime(requisition.createdAt)}`],
            ['Perkiraan nilai', formatRupiah(requisition.amount)],
            ['Belum masuk PO', formatRupiah(requisition.openCommitment)],
          ]}
        />
        <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
          Barang yang dibeli
        </Typography>
        <DataTable
          rows={requisition.lines}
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
              header: 'Qty',
              align: 'right',
              render: (line) => `${formatDecimal(line.qty)} ${line.item.uom}`,
            },
            {
              header: 'Harga satuan',
              align: 'right',
              render: (line) => formatRupiah(line.estPrice),
            },
            { header: 'Nilai', align: 'right', render: (line) => formatRupiah(line.amount) },
            {
              header: 'Masuk PO',
              align: 'right',
              render: (line) => formatDecimal(line.qtyOrdered),
            },
          ]}
        />
      </DocumentLayout>
    </>
  );
}
