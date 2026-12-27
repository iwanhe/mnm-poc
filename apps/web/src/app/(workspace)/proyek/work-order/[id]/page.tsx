import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { DocumentActions } from '@/components/document-actions';
import { DocumentChip } from '@/components/document-chip';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { WORK_ORDER_STATUSES, WORK_ORDER_TYPES, type WorkOrder } from '@/features/projects/types';
import { WbsLink } from '@/features/projects/wbs-link';
import {
  AddMaterialButton,
  CancelWorkReportButton,
  ReturnMaterialButton,
  WorkOrderActions,
} from '@/features/projects/work-order-actions';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { formatDate, formatDateTime, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Work Order' };

const heading = { component: 'h2', variant: 'h6', sx: { mt: 3 } } as const;

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'work-order.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const order = await loadDocument(
    api.GET('/api/v1/work-orders/{id}', { params: { path: { id } } }),
  );
  const { commands } = order;
  const priced = can(user, 'project-cost.read');
  const hours = (actual: string, planned: string) =>
    `${formatDecimal(actual)} dari ${formatDecimal(planned)}`;
  return (
    <>
      <PageHeader
        title={`Work Order ${order.woNo}`}
        action={
          <DocumentActions>
            {commands.includes('update') && (
              <Button variant="outlined" href={`/proyek/work-order/${id}/ubah`}>
                Ubah
              </Button>
            )}
            <WorkOrderActions order={order} />
            {commands.includes('issue') && (
              <Button variant="contained" href={`/proyek/work-order/${id}/keluarkan`}>
                Keluarkan material
              </Button>
            )}
          </DocumentActions>
        }
      />
      <FactList
        facts={[
          [
            'Status',
            <DocumentChip key="status" status={order.status} labels={WORK_ORDER_STATUSES} />,
          ],
          ['Jenis', WORK_ORDER_TYPES[order.type]],
          ['Pekerjaan', <WbsLink key="wbs" wbs={order.wbs} linked={can(user, 'project.read')} />],
          ['Uraian', order.description],
          ['Jadwal', `${formatDate(order.startDate)} sampai ${formatDate(order.endDate)}`],
          ['Dibuat', `${order.createdBy}, ${formatDateTime(order.createdAt)}`],
        ]}
      />
      <Typography {...heading}>Proses</Typography>
      <DataTable
        rows={order.operations}
        rowKey={(line) => line.id}
        emptyText="Tanpa jam kerja."
        columns={[
          { header: 'Proses', render: (line) => line.name },
          { header: 'Mesin', render: (line) => line.workCenter.name },
          {
            header: 'Jam mesin',
            align: 'right',
            render: (line) => hours(line.machineHours, line.plannedMachineHours),
          },
          {
            header: 'Jam orang',
            align: 'right',
            render: (line) => hours(line.labourHours, line.plannedLabourHours),
          },
        ]}
      />
      <Typography {...heading}>Material</Typography>
      {commands.includes('add-material') && (
        <Stack direction="row" sx={{ my: 1 }}>
          <AddMaterialButton order={order} />
        </Stack>
      )}
      <DataTable
        rows={order.materials}
        rowKey={(line) => line.item.id}
        emptyText="Tanpa material."
        columns={[
          { header: 'Item', render: (line) => <ItemCell item={line.item} /> },
          {
            header: 'Rencana',
            align: 'right',
            render: (line) => `${formatDecimal(line.qtyPlanned)} ${line.item.uom}`,
          },
          {
            header: 'Dikeluarkan',
            align: 'right',
            render: (line) => formatDecimal(line.qtyIssued),
          },
        ]}
      />
      {order.issues.length > 0 && (
        <>
          <Typography {...heading}>Material yang dikeluarkan</Typography>
          <DataTable
            rows={order.issues}
            rowKey={(line) => line.ledgerId}
            emptyText=""
            columns={[
              { header: 'Transaksi', render: (line) => line.txnNo },
              { header: 'Tanggal', render: (line) => formatDate(line.txnDate) },
              { header: 'Item', render: (line) => line.item.name },
              { header: 'Lot', render: (line) => line.lot?.lotNo ?? '-' },
              {
                header: 'Qty',
                align: 'right',
                render: (line) => `${formatDecimal(line.qty)} ${line.item.uom}`,
              },
              ...(priced
                ? [
                    {
                      header: 'Nilai',
                      align: 'right' as const,
                      render: (line: WorkOrder['issues'][number]) => formatRupiah(line.value!),
                    },
                  ]
                : []),
            ]}
            actions={
              commands.includes('issue')
                ? (line) => <ReturnMaterialButton order={order} line={line} />
                : undefined
            }
          />
        </>
      )}
      <Typography {...heading}>Laporan jam kerja</Typography>
      <DataTable
        rows={order.reports}
        rowKey={(line) => line.id}
        emptyText="Belum ada laporan."
        columns={[
          {
            header: 'Nomor',
            render: (line) => (
              <>
                {line.reportNo}
                {line.cancelled && ' (dibatalkan)'}
                <Typography variant="body2" color="textSecondary">
                  {formatDate(line.reportDate)}, {line.createdBy}
                </Typography>
              </>
            ),
          },
          { header: 'Proses', render: (line) => line.operation },
          {
            header: 'Jam mesin',
            align: 'right',
            render: (line) => formatDecimal(line.machineHours),
          },
          {
            header: 'Jam orang',
            align: 'right',
            render: (line) => formatDecimal(line.labourHours),
          },
          ...(priced
            ? [
                {
                  header: 'Biaya',
                  align: 'right' as const,
                  render: (line: WorkOrder['reports'][number]) => formatRupiah(line.cost!),
                },
              ]
            : []),
          { header: 'Catatan', render: (line) => line.notes ?? '-' },
        ]}
        actions={
          commands.includes('report')
            ? (line) => !line.cancelled && <CancelWorkReportButton order={order} report={line} />
            : undefined
        }
      />
    </>
  );
}
