import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Link from '@mui/material/Link';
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
import { AwardButton, CancelRfqButton } from '@/features/purchasing/rfq-actions';
import { RFQ_STATUSES } from '@/features/purchasing/types';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { formatDate, formatDateTime, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'RFQ' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'rfq.read')) return <AccessDenied />;

  const { id } = await params;
  const api = await serverApi();
  const rfq = await loadDocument(api.GET('/api/v1/rfqs/{id}', { params: { path: { id } } }));
  const quoting = rfq.commands.includes('quote');

  return (
    <>
      <PageHeader
        title={rfq.rfqNo}
        action={
          <DocumentActions>
            {rfq.commands.includes('cancel') && <CancelRfqButton rfq={rfq} />}
            {quoting && (
              <Button variant="contained" href={`/pembelian/rfq/${id}/penawaran`}>
                Catat penawaran
              </Button>
            )}
          </DocumentActions>
        }
      />
      <FactList
        facts={[
          ['Status', <DocumentChip key="status" status={rfq.status} labels={RFQ_STATUSES} />],
          ['Gudang penerima', rfq.warehouse.name],
          ['Batas penawaran', formatDate(rfq.dueDate)],
          ['Dibuat', `${rfq.createdBy}, ${formatDateTime(rfq.createdAt)}`],
          ['Catatan', rfq.notes ?? '-'],
          ...(rfq.order
            ? [
                [
                  'Purchase Order',
                  <Link key="po" href={`/pembelian/po/${rfq.order.id}`}>
                    {rfq.order.docNo}
                  </Link>,
                ] as const,
              ]
            : []),
        ]}
      />
      <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
        Penawaran vendor
      </Typography>
      <DataTable
        rows={rfq.quotations}
        rowKey={(row) => row.id}
        emptyText="Belum ada penawaran."
        columns={[
          {
            header: 'Vendor',
            render: (row) => (
              <>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {row.vendor.name}
                  </Typography>
                  {row.lowest && (
                    <Chip size="small" variant="outlined" color="success" label="Termurah" />
                  )}
                </Stack>
                {row.notes && (
                  <Typography variant="body2" color="textSecondary">
                    {row.notes}
                  </Typography>
                )}
              </>
            ),
          },
          { header: 'Nomor', render: (row) => row.quoteNo ?? '-' },
          {
            header: 'Berlaku sampai',
            render: (row) => (row.validUntil ? formatDate(row.validUntil) : '-'),
          },
          { header: 'Total', align: 'right', render: (row) => formatRupiah(row.amount) },
        ]}
        actions={
          quoting
            ? (row) => (
                <>
                  <Button
                    size="small"
                    aria-label={`Ubah penawaran ${row.vendor.name}`}
                    href={`/pembelian/rfq/${id}/penawaran?ganti=${row.id}`}
                  >
                    Ubah
                  </Button>
                  <AwardButton rfq={rfq} quotation={row} />
                </>
              )
            : undefined
        }
      />
      <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
        Harga per barang
      </Typography>
      <DataTable
        rows={rfq.lines}
        rowKey={(line) => line.id}
        emptyText=""
        columns={[
          { header: 'Item', render: (line) => <ItemCell item={line.item} /> },
          { header: 'PR', render: (line) => line.requisition.docNo },
          {
            header: 'Qty',
            align: 'right',
            render: (line) => `${formatDecimal(line.qty)} ${line.item.uom}`,
          },
          ...rfq.quotations.map(({ vendor, prices }) => ({
            header: vendor.name,
            align: 'right' as const,
            render: (line: (typeof rfq.lines)[number]) =>
              formatRupiah(prices.find((price) => price.rfqLineId === line.id)!.unitPrice),
          })),
        ]}
      />
    </>
  );
}
