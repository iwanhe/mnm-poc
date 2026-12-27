import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { DocumentActions } from '@/components/document-actions';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { CreditNoteButton } from '@/features/receivables/credit-note-actions';
import type { CustomerReturn } from '@/features/sales/types';
import { LOT_QUALITY } from '@/features/stock/types';
import { formatDate, formatDateTime, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Retur customer' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'customer-return.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const row = await loadDocument(
    api.GET('/api/v1/customer-returns/{id}', { params: { path: { id } } }),
  );
  const { creditNote, delivery } = row;
  return (
    <>
      <PageHeader
        title={`Retur ${row.returnNo}`}
        action={
          <DocumentActions>
            {row.canCredit && <CreditNoteButton returnId={id} reason={row.reason} />}
          </DocumentActions>
        }
      />
      <FactList
        facts={[
          ['Customer', row.customer.name],
          ['Business Unit', row.businessUnit.name],
          [
            'Surat jalan asal',
            can(user, 'delivery.read') ? (
              <Link key="delivery" href={`/penjualan/pengiriman/${delivery.id}`}>
                {delivery.docNo}
              </Link>
            ) : (
              delivery.docNo
            ),
          ],
          ['Diterima gudang', formatDate(row.receivedDate)],
          ['Surat jalan retur', row.reference ?? '-'],
          ['Alasan', row.reason],
          ['Keputusan QC', row.inspected ? 'Selesai' : 'Menunggu QC'],
          [
            'Nota kredit',
            creditNote ? (
              can(user, 'receivable.read') ? (
                <Link key="note" href={`/piutang/nota-kredit/${creditNote.id}`}>
                  {creditNote.docNo}
                </Link>
              ) : (
                creditNote.docNo
              )
            ) : (
              'Belum ada'
            ),
          ],
          ['Dicatat', `${row.createdBy}, ${formatDateTime(row.createdAt)}`],
        ]}
      />
      <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
        Barang
      </Typography>
      <DataTable
        rows={row.lines}
        rowKey={(line) => line.id}
        emptyText=""
        columns={[
          { header: 'Barang', render: (line) => line.description },
          {
            header: 'Lot',
            render: (line) =>
              line.lot ? <Link href={`/stok/lot/${line.lot.id}`}>{line.lot.docNo}</Link> : '-',
          },
          {
            header: 'Mutu',
            render: (line) => (line.qualityStatus ? LOT_QUALITY[line.qualityStatus] : '-'),
          },
          {
            header: 'Qty',
            align: 'right',
            render: (line) => `${formatDecimal(line.qty)} ${line.uom}`,
          },
          ...(row.lines.some(({ amount }) => amount !== null)
            ? [
                {
                  header: 'Nilai jual, tanpa PPN',
                  align: 'right' as const,
                  render: (line: CustomerReturn['lines'][number]) => formatRupiah(line.amount!),
                },
              ]
            : []),
        ]}
      />
    </>
  );
}
