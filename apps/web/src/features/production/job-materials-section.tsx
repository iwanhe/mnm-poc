import 'server-only';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { DataTable } from '@/components/data-table';
import { DocumentChip } from '@/components/document-chip';
import { can, requireUser } from '@/features/auth/current-user';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { formatDate, formatDecimal } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';
import {
  AddMaterialButton,
  HeldActions,
  MaterialActions,
  ReturnIssueButton,
} from './material-actions';
import { NOT_STORAGE } from './places';
import { ADDITION_STATUSES, type Job } from './types';

const heading = { component: 'h2', variant: 'h6', sx: { mt: 3 } } as const;

/** Material Job yang sudah disetujui: kebutuhan, stok yang dipesan, dan pemakaiannya. */
export async function JobMaterialsSection({ job }: { job: Job }) {
  const user = await requireUser();
  const api = await serverApi();
  const materials = await loadDocument(
    api.GET('/api/v1/jobs/{id}/materials', { params: { path: { id: job.id } } }),
  );
  const { needs, held, issues, additions, requisitions, commands, version } = materials;
  const target = { jobId: job.id, version };
  const storage =
    commands.includes('stage') && held.some(({ staged }) => staged)
      ? await loadOptions.places(api, { warehouseId: materials.warehouseId }, NOT_STORAGE)
      : [];
  const vendors =
    commands.includes('stage') && held.some(({ staged }) => !staged)
      ? await loadOptions.vendorLocations(api, materials.warehouseId)
      : [];
  const buys = needs.some(
    ({ madeBy, qtyShort, qtyRequested }) => !madeBy && Number(qtyShort) > Number(qtyRequested),
  );
  const qty = (value: string) => (Number(value) === 0 ? '-' : formatDecimal(value));

  return (
    <>
      <Typography {...heading}>Material</Typography>
      <Stack direction="row" spacing={1} useFlexGap sx={{ my: 1, flexWrap: 'wrap' }}>
        <MaterialActions {...target} jobNo={job.jobNo} materials={materials} />
        {commands.includes('request') &&
          (buys || job.operations.some((line) => !line.workCenter)) && (
            <Button variant="outlined" href={`/pembelian/pr/baru?job=${job.id}`}>
              Minta pembelian
            </Button>
          )}
        {commands.includes('add') && <AddMaterialButton jobId={job.id} />}
      </Stack>
      <DataTable
        rows={needs}
        rowKey={(line) => line.item.id}
        emptyText=""
        columns={[
          {
            header: 'Item',
            render: (line) => (
              <>
                <ItemCell item={line.item} />
                {line.madeBy && (
                  <Typography variant="body2">
                    Dibuat di Job{' '}
                    <Link href={`/produksi/job/${line.madeBy.id}`}>{line.madeBy.docNo}</Link>
                  </Typography>
                )}
              </>
            ),
          },
          {
            header: 'Kebutuhan',
            align: 'right',
            render: (line) => `${formatDecimal(line.qtyRequired)} ${line.item.uom}`,
          },
          { header: 'Dipesan', align: 'right', render: (line) => qty(line.qtyReserved) },
          { header: 'Keluar gudang', align: 'right', render: (line) => qty(line.qtyStaged) },
          { header: 'Dipakai', align: 'right', render: (line) => qty(line.qtyIssued) },
          { header: 'Kurang', align: 'right', render: (line) => qty(line.qtyShort) },
          ...(requisitions.length > 0
            ? [
                {
                  header: 'Di PR',
                  align: 'right' as const,
                  render: (line: (typeof needs)[number]) => qty(line.qtyRequested),
                },
              ]
            : []),
        ]}
      />
      {requisitions.length > 0 && (
        <Typography variant="body2" sx={{ mt: 1 }}>
          Purchase Requisition:{' '}
          {requisitions.map(({ id, docNo }, index) => (
            <span key={id}>
              {index > 0 && ', '}
              {can(user, 'purchase-requisition-all.read') ? (
                <Link href={`/pembelian/pr/${id}`}>{docNo}</Link>
              ) : (
                docNo
              )}
            </span>
          ))}
        </Typography>
      )}

      {held.length > 0 && (
        <>
          <Typography {...heading}>Stok yang dipesan</Typography>
          <DataTable
            rows={held}
            rowKey={(row) => row.balanceId}
            emptyText=""
            columns={[
              { header: 'Item', render: (row) => <ItemCell item={row.item} /> },
              {
                header: 'Lot',
                render: (row) => (
                  <>
                    {row.lotNo ?? '-'}
                    {row.owner && ` (milik ${row.owner})`}
                  </>
                ),
              },
              {
                header: 'Tempat',
                render: (row) => `${row.location.name}${row.binCode ? `, bin ${row.binCode}` : ''}`,
              },
              {
                header: 'Qty',
                align: 'right',
                render: (row) => `${formatDecimal(row.qty)} ${row.item.uom}`,
              },
            ]}
            actions={
              commands.some((command) => ['reserve', 'stage', 'issue'].includes(command))
                ? (row) => (
                    <HeldActions
                      {...target}
                      row={row}
                      commands={commands}
                      storage={storage}
                      vendors={vendors}
                    />
                  )
                : undefined
            }
          />
        </>
      )}

      {issues.length > 0 && (
        <>
          <Typography {...heading}>Pemakaian</Typography>
          <DataTable
            rows={issues}
            rowKey={(row) => row.ledgerId}
            emptyText=""
            columns={[
              { header: 'Item', render: (row) => <ItemCell item={row.item} /> },
              { header: 'Lot', render: (row) => row.lotNo ?? '-' },
              { header: 'Tanggal', render: (row) => formatDate(row.txnDate) },
              { header: 'Dicatat', render: (row) => row.createdBy },
              {
                header: 'Qty',
                align: 'right',
                render: (row) => `${formatDecimal(row.qty)} ${row.item.uom}`,
              },
              {
                header: 'Setelah dikembalikan',
                align: 'right',
                render: (row) => formatDecimal(row.qtyLeft),
              },
            ]}
            actions={
              commands.includes('issue')
                ? (row) => Number(row.qtyLeft) > 0 && <ReturnIssueButton {...target} issue={row} />
                : undefined
            }
          />
        </>
      )}

      {additions.length > 0 && (
        <>
          <Typography {...heading}>Tambahan di luar recipe</Typography>
          <DataTable
            rows={additions}
            rowKey={(row) => row.id}
            emptyText=""
            columns={[
              {
                header: 'Nomor',
                render: (row) => (
                  <Link href={`/produksi/tambah-material/${row.id}`}>{row.additionNo}</Link>
                ),
              },
              { header: 'Item', render: (row) => <ItemCell item={row.item} /> },
              {
                header: 'Qty',
                align: 'right',
                render: (row) => `${formatDecimal(row.qty)} ${row.item.uom}`,
              },
              { header: 'Alasan', render: (row) => row.reason },
              {
                header: 'Status',
                render: (row) => <DocumentChip status={row.status} labels={ADDITION_STATUSES} />,
              },
            ]}
          />
        </>
      )}
    </>
  );
}
