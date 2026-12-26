import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { ReturnButton } from '@/features/purchasing/return-button';
import type { Receipt } from '@/features/purchasing/types';
import { LotChip } from '@/features/stock/lot-chip';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { placeName } from '@/features/stock/types';
import { formatDate, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Penerimaan barang' };

type Line = Receipt['lines'][number];

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'goods-receipt.read')) return <AccessDenied />;

  const { id } = await params;
  const api = await serverApi();
  const receipt = await loadDocument(
    api.GET('/api/v1/goods-receipts/{id}', { params: { path: { id } } }),
  );

  return (
    <>
      <PageHeader title={receipt.grNo} />
      <FactList
        facts={[
          [
            'Purchase Order',
            <Link key="po" href={`/pembelian/po/${receipt.order.id}`}>
              {receipt.order.docNo}
            </Link>,
          ],
          ['Vendor', receipt.vendor.name],
          ['Tanggal terima', formatDate(receipt.receiptDate)],
          ['Surat jalan', receipt.deliveryNote],
          ['Gudang', receipt.warehouse.name],
          ['Penerima', receipt.receivedBy],
        ]}
      />
      <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
        Barang yang diterima
      </Typography>
      <DataTable
        rows={receipt.lines}
        rowKey={(line) => line.id}
        emptyText=""
        columns={[
          { header: 'Item', render: (line) => <ItemCell item={line.item} /> },
          { header: 'Transaksi', render: (line) => line.txnNo },
          { header: 'Lokasi', render: (line) => placeName(line) },
          {
            header: 'Lot',
            render: ({ lot }) =>
              lot ? (
                <>
                  {lot.lotNo} <LotChip status={lot.qualityStatus} />
                </>
              ) : (
                '-'
              ),
          },
          {
            header: 'Qty',
            align: 'right',
            render: (line) => `${formatDecimal(line.qty)} ${line.item.uom}`,
          },
          {
            header: 'Diretur',
            align: 'right',
            render: (line) => formatDecimal(line.qtyReturned),
          },
          ...(can(user, 'purchase-price.read')
            ? [
                {
                  header: 'Nilai',
                  align: 'right' as const,
                  render: (line: Line) => formatRupiah(line.value ?? '0'),
                },
              ]
            : []),
        ]}
        actions={
          receipt.returnable
            ? (line) =>
                line.qtyReturned !== line.qty && <ReturnButton receipt={receipt} line={line} />
            : undefined
        }
      />
    </>
  );
}
