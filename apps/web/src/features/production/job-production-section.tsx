import 'server-only';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { DataTable } from '@/components/data-table';
import { can, requireUser } from '@/features/auth/current-user';
import { LotChip } from '@/features/stock/lot-chip';
import { formatDate, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';
import { NOT_FOR_OUTPUT } from './places';
import { CancelOutputButton, CancelReportButton, ProductionActions } from './production-actions';
import type { Job, JobProduction } from './types';

const heading = { component: 'h2', variant: 'h6', sx: { mt: 3 } } as const;

type Report = JobProduction['reports'][number];

/** Kemajuan setiap proses, laporan per shift, dan hasil yang sudah masuk stok. */
export async function JobProductionSection({ job }: { job: Job }) {
  const user = await requireUser();
  const api = await serverApi();
  const production = await loadDocument(
    api.GET('/api/v1/jobs/{id}/production', { params: { path: { id: job.id } } }),
  );
  const { item, operations, reports, outputs, services, commands, qtyGood, qtyReceived } =
    production;
  const places = commands.includes('receive')
    ? await loadOptions.places(api, { warehouseId: production.warehouseId }, NOT_FOR_OUTPUT)
    : [];
  const hours = (actual: string, planned: string) =>
    `${formatDecimal(actual)} dari ${formatDecimal(planned)}`;
  const seesCost = reports.some(({ cost }) => cost);

  return (
    <>
      <Typography {...heading}>Produksi</Typography>
      <Typography variant="body2">
        Hasil baik {formatDecimal(qtyGood)} dari rencana {formatDecimal(production.qtyPlanned)}{' '}
        {item.uom}. Masuk stok {formatDecimal(qtyReceived)}.
      </Typography>
      <Stack direction="row" spacing={1} useFlexGap sx={{ my: 1, flexWrap: 'wrap' }}>
        {commands.includes('report') && (
          <Button variant="contained" href={`/produksi/job/${job.id}/lapor`}>
            Laporkan produksi
          </Button>
        )}
        <ProductionActions production={production} places={places} />
      </Stack>
      <DataTable
        rows={operations.map((operation, index) => ({ ...operation, no: index + 1 }))}
        rowKey={(line) => line.id}
        emptyText=""
        columns={[
          { header: 'Proses', render: (line) => `${line.no}. ${line.name}` },
          { header: 'Mesin', render: (line) => line.workCenter?.name ?? 'Vendor' },
          {
            header: 'Jam mesin',
            align: 'right',
            render: (line) =>
              line.workCenter ? hours(line.machineHours, line.plannedMachineHours) : '-',
          },
          {
            header: 'Jam orang',
            align: 'right',
            render: (line) =>
              line.workCenter ? hours(line.labourHours, line.plannedLabourHours) : '-',
          },
          { header: 'Baik', align: 'right', render: (line) => formatDecimal(line.qtyGood) },
          { header: 'Reject', align: 'right', render: (line) => formatDecimal(line.qtyReject) },
        ]}
      />

      {reports.length > 0 && (
        <>
          <Typography {...heading}>Laporan produksi</Typography>
          <DataTable
            rows={reports}
            rowKey={(row) => row.id}
            emptyText=""
            columns={[
              {
                header: 'Nomor',
                render: (row) => (
                  <>
                    {row.reportNo}
                    {row.status === 'CANCELLED' && ' (dibatalkan)'}
                    <Typography variant="body2" color="textSecondary">
                      {formatDate(row.reportDate)} shift {row.shift}, {row.createdBy}
                    </Typography>
                  </>
                ),
              },
              {
                header: 'Proses',
                render: (row) => (
                  <>
                    {row.operation}
                    {row.sideOutputs.map((line, index) => (
                      <Typography key={index} variant="body2" color="textSecondary">
                        {line.item.name}: {formatDecimal(line.qty)} {line.item.uom}
                        {line.reference && ` (${line.reference})`}, {line.location.name}
                      </Typography>
                    ))}
                    {row.notes && (
                      <Typography variant="body2" color="textSecondary">
                        {row.notes}
                      </Typography>
                    )}
                  </>
                ),
              },
              { header: 'Baik', align: 'right', render: (row) => formatDecimal(row.qtyGood) },
              { header: 'Reject', align: 'right', render: (row) => formatDecimal(row.qtyReject) },
              {
                header: 'Jam mesin / orang',
                align: 'right',
                render: (row) =>
                  `${formatDecimal(row.machineHours)} / ${formatDecimal(row.labourHours)}`,
              },
              ...(seesCost
                ? [
                    {
                      header: 'Biaya',
                      align: 'right' as const,
                      render: ({ cost }: Report) =>
                        cost
                          ? formatRupiah(
                              String(
                                Number(cost.machine) + Number(cost.labour) + Number(cost.overhead),
                              ),
                            )
                          : '-',
                    },
                  ]
                : []),
            ]}
            actions={
              commands.includes('report')
                ? (row) => row.status === 'POSTED' && <CancelReportButton report={row} />
                : undefined
            }
          />
        </>
      )}

      {services.length > 0 && (
        <>
          <Typography {...heading}>Jasa vendor</Typography>
          <DataTable
            rows={services}
            rowKey={(row) => row.id}
            emptyText=""
            columns={[
              {
                header: 'Nomor',
                render: (row) => `${row.receiptNo}${row.cancelled ? ' (dibatalkan)' : ''}`,
              },
              { header: 'Jasa', render: (row) => `${row.itemName}, ${row.vendor}` },
              {
                header: 'PO',
                render: ({ order }) =>
                  can(user, 'purchase-order.read') ? (
                    <Link href={`/pembelian/po/${order.id}`}>{order.docNo}</Link>
                  ) : (
                    order.docNo
                  ),
              },
              { header: 'Tanggal', render: (row) => formatDate(row.receiptDate) },
              { header: 'Qty', align: 'right', render: (row) => formatDecimal(row.qty) },
            ]}
          />
        </>
      )}

      {outputs.length > 0 && (
        <>
          <Typography {...heading}>Hasil masuk stok</Typography>
          <DataTable
            rows={outputs}
            rowKey={(row) => row.ledgerId}
            emptyText=""
            columns={[
              {
                header: 'Nomor',
                render: (row) => `${row.txnNo}${row.cancelled ? ' (dibatalkan)' : ''}`,
              },
              { header: 'Tanggal', render: (row) => formatDate(row.txnDate) },
              {
                header: 'Lot',
                render: (row) =>
                  row.lot ? (
                    <>
                      {row.lot.lotNo} <LotChip status={row.lot.qualityStatus} />
                    </>
                  ) : (
                    '-'
                  ),
              },
              { header: 'Lokasi', render: (row) => row.location.name },
              {
                header: 'Qty',
                align: 'right',
                render: (row) => `${formatDecimal(row.qty)} ${item.uom}`,
              },
            ]}
            actions={
              commands.includes('receive')
                ? (row) =>
                    !row.cancelled && <CancelOutputButton production={production} output={row} />
                : undefined
            }
          />
        </>
      )}
    </>
  );
}
