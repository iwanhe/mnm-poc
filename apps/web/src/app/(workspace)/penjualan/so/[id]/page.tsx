import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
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
import { JOB_STATUSES, type JobStatus } from '@/features/production/types';
import { SalesOrderActions } from '@/features/sales/sales-order-actions';
import {
  DELIVERY_STATUSES,
  PRICE_SOURCES,
  SALES_ORDER_STATUSES,
  SALES_TYPES,
} from '@/features/sales/types';
import { formatDate, formatDateTime, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Sales Order' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'sales-order.read')) return <AccessDenied />;

  const { id } = await params;
  const api = await serverApi();
  const order = await loadDocument(
    api.GET('/api/v1/sales-orders/{id}', { params: { path: { id } } }),
  );
  const priced = can(user, 'sales-price.read');
  const { source, sourceDocument } = order;
  const sourcePath = source === 'QUOTATION' ? '/penjualan/quotation' : '/penjualan/harga';

  const facts = (
    <FactList
      facts={[
        [
          'Status',
          <DocumentChip key="status" status={order.status} labels={SALES_ORDER_STATUSES} />,
        ],
        ['Customer', order.customer.name],
        ['PO customer', order.customerPo],
        ['Tipe penjualan', SALES_TYPES[order.salesType]],
        [
          'Asal harga',
          sourceDocument && priced ? (
            <Link key="source" href={`${sourcePath}/${sourceDocument.id}`}>
              {PRICE_SOURCES[source]} {sourceDocument.docNo}
            </Link>
          ) : (
            PRICE_SOURCES[source]
          ),
        ],
        ['Termin pembayaran', order.paymentTerm.name],
        ['Dibuat', `${order.createdBy}, ${formatDateTime(order.createdAt)}`],
        ['Catatan', order.notes ?? '-'],
        ...(order.closeReason ? [['Alasan ditutup kurang kirim', order.closeReason] as const] : []),
        ...(order.amount ? [['Nilai, tanpa PPN', formatRupiah(order.amount)] as const] : []),
      ]}
    />
  );

  return (
    <>
      <PageHeader
        title={order.orderNo}
        action={
          <DocumentActions>
            {order.commands.includes('update') && (
              <Button variant="outlined" href={`/penjualan/so/${id}/ubah`}>
                Ubah
              </Button>
            )}
            <SalesOrderActions order={order} />
            {order.commands.includes('deliver') && (
              <Button variant="contained" href={`/penjualan/pengiriman/baru?so=${id}`}>
                Buat surat jalan
              </Button>
            )}
          </DocumentActions>
        }
      />
      {order.approvals.length > 0 ? (
        <DocumentLayout
          side={
            <ApprovalPanel
              docNo={order.orderNo}
              title={`Tutup SO ${order.customer.name}`}
              approvals={order.approvals}
              decidableStepId={order.decidableStepId}
            />
          }
        >
          {facts}
        </DocumentLayout>
      ) : (
        facts
      )}
      <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
        Yang dipesan
      </Typography>
      <DataTable
        rows={order.lines}
        rowKey={(line) => line.id}
        emptyText=""
        columns={[
          {
            header: 'Barang atau jasa',
            render: (line) => (
              <>
                {line.description}
                {line.item && (
                  <Typography variant="body2" color="textSecondary">
                    {line.item.code}
                  </Typography>
                )}
              </>
            ),
          },
          {
            header: 'Qty',
            align: 'right',
            render: (line) => `${formatDecimal(line.qty)} ${line.uom}`,
          },
          {
            header: 'Diterima customer',
            align: 'right',
            render: (line) => formatDecimal(line.qtyDelivered),
          },
          { header: 'Tanggal kirim', render: (line) => formatDate(line.dueDate) },
          {
            header: 'Job',
            render: (line) =>
              line.jobs.length === 0 ? (
                '-'
              ) : (
                <Stack component="span">
                  {line.jobs.map((job) => (
                    <Link key={job.id} href={`/produksi/job/${job.id}`}>
                      {job.docNo}, {formatDecimal(job.qty)} (
                      {JOB_STATUSES[job.status as JobStatus].toLowerCase()})
                    </Link>
                  ))}
                </Stack>
              ),
          },
          {
            header: 'Toleransi',
            render: (line) =>
              `+${formatDecimal(line.overPct)}% / -${formatDecimal(line.underPct)}%`,
          },
          ...(priced
            ? [
                {
                  header: 'Harga',
                  align: 'right' as const,
                  render: (line: (typeof order.lines)[number]) =>
                    formatRupiah(line.unitPrice ?? '0'),
                },
                {
                  header: 'Nilai',
                  align: 'right' as const,
                  render: (line: (typeof order.lines)[number]) => formatRupiah(line.amount ?? '0'),
                },
              ]
            : []),
        ]}
        actions={
          order.commands.includes('job')
            ? (line) =>
                line.item && (
                  <Button
                    size="small"
                    aria-label={`Buat Job ${line.description}`}
                    href={`/produksi/job/baru?so=${id}&baris=${line.id}`}
                  >
                    Buat Job
                  </Button>
                )
            : undefined
        }
      />
      {order.deliveries.length > 0 && (
        <>
          <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
            Surat jalan
          </Typography>
          <DataTable
            rows={order.deliveries}
            rowKey={(delivery) => delivery.id}
            emptyText=""
            columns={[
              {
                header: 'Nomor',
                render: (delivery) => (
                  <Link href={`/penjualan/pengiriman/${delivery.id}`}>{delivery.docNo}</Link>
                ),
              },
              {
                header: 'Status',
                render: (delivery) => (
                  <DocumentChip status={delivery.status} labels={DELIVERY_STATUSES} />
                ),
              },
            ]}
          />
        </>
      )}
    </>
  );
}
