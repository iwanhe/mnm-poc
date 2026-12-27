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
import { OrderActions } from '@/features/purchasing/order-actions';
import {
  CancelServiceButton,
  ReceiveServiceButton,
} from '@/features/purchasing/service-receipt-buttons';
import { type Order, ORDER_STATUSES } from '@/features/purchasing/types';
import { ItemCell } from '@/features/stock/stock-key-columns';
import {
  formatDate,
  formatDateTime,
  formatDecimal,
  formatRupiah,
  subtractDecimal,
} from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Purchase Order' };

type OrderLine = Order['lines'][number];

/** Null bila user tidak boleh melihat harga. */
const money = (value: string | null) => (value ? formatRupiah(value) : '-');

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'purchase-order.read')) return <AccessDenied />;

  const { id } = await params;
  const api = await serverApi();
  const order = await loadDocument(
    api.GET('/api/v1/purchase-orders/{id}', { params: { path: { id } } }),
  );

  const receivesService = order.commands.includes('receive-service');

  return (
    <>
      <PageHeader
        title={order.poNo}
        action={
          <DocumentActions>
            {order.commands.includes('update') && (
              <Button variant="outlined" href={`/pembelian/po/${id}/ubah`}>
                Ubah
              </Button>
            )}
            <OrderActions order={order} />
            {order.commands.includes('receive') && (
              <Button variant="contained" href={`/pembelian/po/${id}/terima`}>
                Terima barang
              </Button>
            )}
          </DocumentActions>
        }
      />
      <DocumentLayout
        side={
          <ApprovalPanel
            docNo={order.poNo}
            title={order.vendor.name}
            approvals={order.approvals}
            decidableStepId={order.decidableStepId}
          />
        }
      >
        <FactList
          facts={[
            ['Status', <DocumentChip key="status" status={order.status} labels={ORDER_STATUSES} />],
            ...(order.revision > 0 ? [['Perubahan ke', String(order.revision)] as const] : []),
            ['Vendor', order.vendor.name],
            [
              'Asal penawaran',
              order.rfq ? (
                <Link key="rfq" href={`/pembelian/rfq/${order.rfq.id}`}>
                  {order.rfq.docNo}
                </Link>
              ) : (
                'Tanpa RFQ'
              ),
            ],
            ...(order.vendorReason ? [['Alasan memilih vendor', order.vendorReason] as const] : []),
            ['Gudang penerima', order.warehouse.name],
            ['Perkiraan tiba', formatDate(order.expectedDate)],
            ['Termin pembayaran', order.paymentTerm.name],
            ...(order.amount
              ? [['Nilai', `${formatRupiah(order.amount)}, tanpa PPN dan ongkos kirim`] as const]
              : []),
            ['Dibuat', `${order.createdBy}, ${formatDateTime(order.createdAt)}`],
            ['Catatan', order.notes ?? '-'],
          ]}
        />
        <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
          Barang dan jasa yang dipesan
        </Typography>
        <DataTable
          rows={order.lines}
          rowKey={(line) => line.id}
          emptyText=""
          actions={
            receivesService && order.status === 'APPROVED'
              ? (line) =>
                  line.service &&
                  Number(subtractDecimal(line.qty, line.qtyReceived)) > 0 && (
                    <ReceiveServiceButton order={order} line={line} />
                  )
              : undefined
          }
          columns={[
            { header: 'Item', render: (line) => <ItemCell item={line.item} /> },
            { header: 'PR', render: (line) => line.requisition.docNo },
            {
              header: 'Qty',
              align: 'right',
              render: (line) => `${formatDecimal(line.qty)} ${line.item.uom}`,
            },
            {
              header: 'Diterima',
              align: 'right',
              render: (line) => formatDecimal(line.qtyReceived),
            },
            ...(order.amount
              ? [
                  {
                    header: 'Harga satuan',
                    align: 'right' as const,
                    render: (line: OrderLine) => money(line.unitPrice),
                  },
                  {
                    header: 'Nilai',
                    align: 'right' as const,
                    render: (line: OrderLine) => money(line.amount),
                  },
                ]
              : []),
          ]}
        />
        {order.receipts.length > 0 && (
          <>
            <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
              Penerimaan
            </Typography>
            <DataTable
              rows={order.receipts}
              rowKey={(receipt) => receipt.id}
              emptyText=""
              columns={[
                {
                  header: 'Nomor',
                  render: (receipt) => (
                    <Link href={`/pembelian/penerimaan/${receipt.id}`} variant="body2">
                      {receipt.docNo}
                    </Link>
                  ),
                },
                { header: 'Tanggal', render: (receipt) => formatDate(receipt.receiptDate) },
                { header: 'Surat jalan', render: (receipt) => receipt.deliveryNote },
              ]}
            />
          </>
        )}
        {order.serviceReceipts.length > 0 && (
          <>
            <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
              Jasa yang diterima
            </Typography>
            <DataTable
              rows={order.serviceReceipts}
              rowKey={(receipt) => receipt.id}
              emptyText=""
              columns={[
                {
                  header: 'Nomor',
                  render: (receipt) =>
                    `${receipt.docNo}${receipt.cancelled ? ' (dibatalkan)' : ''}`,
                },
                { header: 'Jasa', render: (receipt) => receipt.itemName },
                { header: 'Tanggal', render: (receipt) => formatDate(receipt.receiptDate) },
                { header: 'Referensi', render: (receipt) => receipt.reference },
                {
                  header: 'Untuk',
                  render: ({ job, wbs }) => {
                    if (wbs) return <WbsLink wbs={wbs} linked={can(user, 'project.read')} />;
                    if (!job) return '-';
                    return can(user, 'job.read') ? (
                      <Link href={`/produksi/job/${job.id}`}>{job.docNo}</Link>
                    ) : (
                      job.docNo
                    );
                  },
                },
                {
                  header: 'Qty',
                  align: 'right',
                  render: (receipt) => formatDecimal(receipt.qty),
                },
              ]}
              actions={
                receivesService
                  ? (receipt) =>
                      !receipt.cancelled && <CancelServiceButton order={order} receipt={receipt} />
                  : undefined
              }
            />
          </>
        )}
        {order.revisions.map((change) => (
          <section key={change.revision}>
            <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
              Sebelum perubahan ke-{change.revision}
            </Typography>
            <Typography variant="body2" color="textSecondary">
              {change.reason}. {change.changedBy}, {formatDateTime(change.changedAt)}
            </Typography>
            <DataTable
              rows={change.lines}
              rowKey={(line) => line.itemCode}
              emptyText=""
              columns={[
                {
                  header: 'Item',
                  render: (line) => `${line.itemCode} ${line.itemName}`,
                },
                {
                  header: 'Qty',
                  align: 'right',
                  render: (line) => `${formatDecimal(line.qty)} ${line.uom}`,
                },
                {
                  header: 'Harga satuan',
                  align: 'right',
                  render: (line) => money(line.unitPrice),
                },
              ]}
            />
          </section>
        ))}
      </DocumentLayout>
    </>
  );
}
