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
import { CreditNoteButton } from '@/features/receivables/credit-note-actions';
import { CustomerInvoiceActions } from '@/features/receivables/customer-invoice-actions';
import {
  BILLING_KINDS,
  CREDIT_NOTE_STATUSES,
  CUSTOMER_INVOICE_STATUSES,
} from '@/features/receivables/types';
import { formatDate, formatDateTime, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Faktur customer' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'receivable.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const invoice = await loadDocument(
    api.GET('/api/v1/customer-invoices/{id}', { params: { path: { id } } }),
  );
  const { vat, project, journal, kind } = invoice;
  return (
    <>
      <PageHeader
        title={`Faktur ${invoice.invoiceNo}`}
        action={
          <DocumentActions>
            <Button variant="outlined" href={`/piutang/faktur/${id}/cetak`}>
              Cetak
            </Button>
            <CustomerInvoiceActions invoice={invoice} />
            {invoice.commands.includes('credit') && <CreditNoteButton invoiceId={id} />}
          </DocumentActions>
        }
      />
      <FactList
        facts={[
          [
            'Status',
            <DocumentChip
              key="status"
              status={invoice.status}
              labels={CUSTOMER_INVOICE_STATUSES}
            />,
          ],
          ['Customer', invoice.customer.name],
          ['Business Unit', invoice.businessUnit.name],
          ...(project
            ? [
                [
                  'Proyek',
                  <Link key="project" href={`/proyek/${project.id}`}>
                    {project.docNo}
                  </Link>,
                ] as const,
              ]
            : []),
          ['Tanggal', formatDate(invoice.invoiceDate)],
          ['Jatuh tempo', `${formatDate(invoice.dueDate)}, ${invoice.paymentTerm.name}`],
          ['Faktur pajak', invoice.taxInvoiceNo ?? 'Belum diisi'],
          ['Nilai sebelum pajak', formatRupiah(invoice.netAmount)],
          ...(vat ? [[vat.rate.name, formatRupiah(vat.amount)] as const] : []),
          ['Harus dibayar', formatRupiah(invoice.totalAmount)],
          ...(invoice.outstanding !== null
            ? [['Sisa piutang', formatRupiah(invoice.outstanding)] as const]
            : []),
          ...(kind === 'PROGRESS'
            ? [['Retensi, ditagih terpisah', formatRupiah(invoice.retentionAmount)] as const]
            : []),
          [
            'Jurnal',
            can(user, 'finance.read') ? (
              <Link key="journal" href={`/keuangan/jurnal/${journal.id}`}>
                {journal.docNo}
              </Link>
            ) : (
              journal.docNo
            ),
          ],
          ['Catatan', invoice.notes ?? '-'],
          ['Dibuat', `${invoice.createdBy}, ${formatDateTime(invoice.createdAt)}`],
        ]}
      />
      <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
        Yang ditagih
      </Typography>
      <DataTable
        rows={invoice.lines.map((line, index) => ({ ...line, key: String(index) }))}
        rowKey={(line) => line.key}
        emptyText=""
        columns={[
          { header: BILLING_KINDS[kind], render: (line) => line.source.docNo },
          { header: 'Uraian', render: (line) => line.description },
          ...(kind === 'DELIVERY'
            ? [
                {
                  header: 'Qty',
                  align: 'right' as const,
                  render: (line: (typeof invoice.lines)[number]) =>
                    `${formatDecimal(line.qty!)} ${line.uom}`,
                },
                {
                  header: 'Harga',
                  align: 'right' as const,
                  render: (line: (typeof invoice.lines)[number]) => formatRupiah(line.unitPrice!),
                },
              ]
            : []),
          { header: 'Nilai', align: 'right', render: (line) => formatRupiah(line.amount) },
        ]}
      />
      {invoice.credits.length > 0 && (
        <>
          <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
            Nota kredit
          </Typography>
          <DataTable
            rows={invoice.credits}
            rowKey={(line) => line.note.id}
            emptyText=""
            columns={[
              {
                header: 'Nomor',
                render: (line) => (
                  <Link href={`/piutang/nota-kredit/${line.note.id}`}>{line.note.docNo}</Link>
                ),
              },
              { header: 'Tanggal', render: (line) => formatDate(line.date) },
              { header: 'Status', render: (line) => CREDIT_NOTE_STATUSES[line.status] },
              { header: 'Jumlah', align: 'right', render: (line) => formatRupiah(line.amount) },
            ]}
          />
        </>
      )}
      {invoice.receipts.length > 0 && (
        <>
          <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
            Penerimaan
          </Typography>
          <DataTable
            rows={invoice.receipts}
            rowKey={(line) => line.id}
            emptyText=""
            columns={[
              {
                header: 'Nomor',
                render: (line) => (
                  <Link href={`/piutang/penerimaan/${line.receipt.id}`}>{line.receipt.docNo}</Link>
                ),
              },
              { header: 'Tanggal', render: (line) => formatDate(line.date) },
              {
                header: 'PPh dipotong',
                align: 'right',
                render: (line) => formatRupiah(line.withheldAmount),
              },
              { header: 'Diterima', align: 'right', render: (line) => formatRupiah(line.amount) },
            ]}
          />
        </>
      )}
    </>
  );
}
