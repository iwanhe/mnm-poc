import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { DocumentActions } from '@/components/document-actions';
import { DocumentChip } from '@/components/document-chip';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { DeliveryActions } from '@/features/sales/delivery-actions';
import { type Delivery, DELIVERY_STATUSES } from '@/features/sales/types';
import { formatDate, formatDateTime, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Surat jalan' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'delivery.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const delivery = await loadDocument(
    api.GET('/api/v1/deliveries/{id}', { params: { path: { id } } }),
  );
  const path = `/penjualan/pengiriman/${id}`;
  const priced = delivery.lines.some(({ amount }) => amount !== null);
  return (
    <>
      <PageHeader
        title={`Surat jalan ${delivery.deliveryNo}`}
        action={
          <DocumentActions>
            <Button variant="outlined" href={`${path}/cetak`}>
              Cetak
            </Button>
            <DeliveryActions delivery={delivery} />
            {delivery.commands.includes('confirm') && (
              <Button variant="contained" href={`${path}/terima`}>
                Catat tanda terima
              </Button>
            )}
            {delivery.commands.includes('return') && (
              <Button variant="outlined" href={`${path}/retur`}>
                Terima retur
              </Button>
            )}
          </DocumentActions>
        }
      />
      <FactList
        facts={[
          [
            'Status',
            <DocumentChip key="status" status={delivery.status} labels={DELIVERY_STATUSES} />,
          ],
          ['Customer', delivery.customer.name],
          [
            'Sales Order',
            <Link key="order" href={`/penjualan/so/${delivery.order.id}`}>
              {delivery.order.docNo}
            </Link>,
          ],
          ['PO customer', delivery.customerPo],
          ['Gudang asal', delivery.warehouse?.name ?? '-'],
          ['Kendaraan', delivery.vehicle ?? '-'],
          ['Dibuat', `${delivery.createdBy}, ${formatDateTime(delivery.createdAt)}`],
          ['Berangkat', delivery.shipDate ? formatDate(delivery.shipDate) : '-'],
          [
            'Diterima',
            delivery.receivedDate
              ? `${formatDate(delivery.receivedDate)} oleh ${delivery.receiverName}, dicatat ${delivery.confirmedBy}`
              : '-',
          ],
          ['Catatan', delivery.notes ?? '-'],
          ...(delivery.receiptNotes
            ? [['Catatan penerimaan', delivery.receiptNotes] as const]
            : []),
        ]}
      />
      <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
        Isi kiriman
      </Typography>
      <DataTable
        rows={delivery.lines}
        rowKey={(line) => line.id}
        emptyText=""
        columns={[
          {
            header: 'Barang atau jasa',
            render: (line) => (
              <>
                {line.description}
                {line.itemCode && (
                  <Typography variant="body2" color="textSecondary">
                    {line.itemCode}
                  </Typography>
                )}
              </>
            ),
          },
          { header: 'Lot', render: (line) => line.lotNo ?? '-' },
          { header: 'Dari', render: (line) => line.place ?? '-' },
          {
            header: delivery.weighed ? 'Menurut catatan' : 'Dikirim',
            align: 'right',
            render: (line) => `${formatDecimal(line.qty)} ${line.uom}`,
          },
          {
            header: delivery.weighed ? 'Berat timbang' : 'Diterima',
            align: 'right',
            render: (line) => (line.qtyAccepted ? formatDecimal(line.qtyAccepted) : '-'),
          },
          ...(delivery.lines.some(({ qtyReturned }) => Number(qtyReturned) > 0)
            ? [
                {
                  header: 'Diretur',
                  align: 'right' as const,
                  render: (line: Delivery['lines'][number]) => formatDecimal(line.qtyReturned),
                },
              ]
            : []),
          ...(priced
            ? [
                {
                  header: 'Pendapatan, tanpa PPN',
                  align: 'right' as const,
                  render: (line: Delivery['lines'][number]) =>
                    line.amount ? formatRupiah(line.amount) : '-',
                },
              ]
            : []),
        ]}
      />
    </>
  );
}
