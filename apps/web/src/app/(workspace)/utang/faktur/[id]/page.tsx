import Alert from '@mui/material/Alert';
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
import { InvoiceActions } from '@/features/payables/invoice-actions';
import { ApplyAdvanceButton, CancelApplicationButton } from '@/features/payables/payment-actions';
import {
  INVOICE_KINDS,
  INVOICE_STATUSES,
  PAYMENT_STATUSES,
  type VendorInvoice,
} from '@/features/payables/types';
import { formatDate, formatDateTime, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Faktur vendor' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'payable.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const invoice = await loadDocument(
    api.GET('/api/v1/vendor-invoices/{id}', { params: { path: { id } } }),
  );
  const { commands, vat, withholding, journal, balance } = invoice;
  const settles =
    can(user, 'payable.manage') && balance !== null && Number(balance.outstanding) > 0;
  const { data: advances = [] } = settles
    ? await api.GET('/api/v1/vendor-advances', {
        params: {
          query: { vendorId: invoice.vendor.id, businessUnitId: invoice.businessUnit.id },
        },
      })
    : {};
  const matched = invoice.kind === 'ORDER';
  const over = invoice.lines.some(
    ({ qty, openQty }) => openQty !== null && Number(qty) > Number(openQty),
  );
  type Line = VendorInvoice['lines'][number];
  return (
    <>
      <PageHeader
        title={`Faktur vendor ${invoice.invoiceNo}`}
        action={
          <DocumentActions>
            {commands.includes('update') && (
              <Button variant="outlined" href={`/utang/faktur/${id}/ubah`}>
                Ubah
              </Button>
            )}
            <InvoiceActions invoice={invoice} />
            <ApplyAdvanceButton invoice={invoice} advances={advances} />
          </DocumentActions>
        }
      />
      <DocumentLayout
        side={
          <ApprovalPanel
            docNo={invoice.invoiceNo}
            title={invoice.vendor.name}
            approvals={invoice.approvals}
            decidableStepId={invoice.decidableStepId}
            {...(matched && { emptyText: 'Hanya perlu keputusan bila harganya berbeda dari PO.' })}
          />
        }
      >
        {over && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            Qty di faktur melebihi yang diterima. Faktur ini tertahan sampai barangnya datang atau
            vendor memperbaikinya.
          </Alert>
        )}
        <FactList
          facts={[
            [
              'Status',
              <DocumentChip key="status" status={invoice.status} labels={INVOICE_STATUSES} />,
            ],
            ['Jenis', INVOICE_KINDS[invoice.kind]],
            ['Vendor', invoice.vendor.name],
            ['Faktur vendor', `${invoice.vendorInvoiceNo}, ${formatDate(invoice.invoiceDate)}`],
            ['Business Unit', invoice.businessUnit.name],
            ['Tanggal buku', formatDate(invoice.postingDate)],
            ['Jatuh tempo', `${formatDate(invoice.dueDate)}, ${invoice.paymentTerm.name}`],
            ['Nilai sebelum pajak', formatRupiah(invoice.netAmount)],
            ...(vat ? [[vat.rate.name, formatRupiah(vat.amount)] as const] : []),
            ...(withholding
              ? [
                  [
                    `Dipotong ${withholding.rate.name}`,
                    formatRupiah(`-${withholding.amount}`),
                  ] as const,
                ]
              : []),
            ['Harus dibayar', formatRupiah(invoice.totalAmount)],
            ...(balance ? [['Sisa utang', formatRupiah(balance.outstanding)] as const] : []),
            ...(journal
              ? [
                  [
                    'Jurnal',
                    can(user, 'finance.read') ? (
                      <Link key="journal" href={`/keuangan/jurnal/${journal.id}`}>
                        {journal.docNo}
                      </Link>
                    ) : (
                      journal.docNo
                    ),
                  ] as const,
                ]
              : []),
            ['Catatan', invoice.notes ?? '-'],
            ['Dibuat', `${invoice.createdBy}, ${formatDateTime(invoice.createdAt)}`],
          ]}
        />
        <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
          {matched ? 'Pencocokan' : 'Biaya'}
        </Typography>
        <DataTable
          rows={invoice.lines}
          rowKey={(line) => line.id}
          emptyText=""
          columns={[
            {
              header: matched ? 'Barang atau jasa' : 'Uraian',
              render: (line) => (
                <>
                  {line.description || 'Penerimaan dibatalkan'}
                  <Typography variant="body2" color="textSecondary">
                    {matched
                      ? line.receiptNo && `${line.receiptNo}, ${line.order!.docNo}`
                      : [
                          line.account && `${line.account.code} ${line.account.name}`,
                          line.department?.name,
                        ]
                          .filter(Boolean)
                          .join(', ')}
                  </Typography>
                </>
              ),
            },
            {
              header: 'Qty',
              align: 'right',
              render: (line) => (
                <>
                  {formatDecimal(line.qty)} {line.uom}
                  {line.openQty !== null && (
                    <Typography variant="body2" color="textSecondary">
                      belum difaktur {formatDecimal(line.openQty)}
                    </Typography>
                  )}
                </>
              ),
            },
            {
              header: 'Harga',
              align: 'right',
              render: (line) => (
                <>
                  {formatRupiah(line.unitPrice)}
                  {line.orderPrice !== null &&
                    Number(line.orderPrice) !== Number(line.unitPrice) && (
                      <Typography variant="body2" color="textSecondary">
                        PO {formatRupiah(line.orderPrice)}
                      </Typography>
                    )}
                </>
              ),
            },
            { header: 'Nilai', align: 'right', render: (line) => formatRupiah(line.amount) },
            ...(matched
              ? [
                  {
                    header: 'Selisih',
                    align: 'right' as const,
                    render: (line: Line) => (
                      <Typography
                        variant="body2"
                        {...(Number(line.variance) !== 0 && { sx: { color: 'error.main' } })}
                      >
                        {formatRupiah(line.variance)}
                      </Typography>
                    ),
                  },
                ]
              : []),
          ]}
        />
        {invoice.payments.length > 0 && (
          <>
            <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
              Pembayaran
            </Typography>
            <DataTable
              rows={invoice.payments}
              rowKey={(line) => line.id}
              emptyText=""
              columns={[
                {
                  header: 'Nomor',
                  render: (line) => (
                    <Link href={`/utang/pembayaran/${line.payment.id}`}>{line.payment.docNo}</Link>
                  ),
                },
                {
                  header: 'Jenis',
                  render: (line) =>
                    line.kind === 'ADVANCE' ? 'Potongan uang muka' : PAYMENT_STATUSES[line.status],
                },
                { header: 'Tanggal', render: (line) => (line.date ? formatDate(line.date) : '-') },
                { header: 'Jumlah', align: 'right', render: (line) => formatRupiah(line.amount) },
              ]}
              actions={
                can(user, 'payable.manage') &&
                invoice.payments.some((line) => line.kind === 'ADVANCE')
                  ? (line) =>
                      line.kind === 'ADVANCE' && (
                        <CancelApplicationButton invoice={invoice} line={line} />
                      )
                  : undefined
              }
            />
          </>
        )}
      </DocumentLayout>
    </>
  );
}
