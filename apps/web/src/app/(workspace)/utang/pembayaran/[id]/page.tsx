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
import { PaymentActions } from '@/features/payables/payment-actions';
import { PAYMENT_KINDS, PAYMENT_STATUSES } from '@/features/payables/types';
import { formatDate, formatDateTime, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Pembayaran vendor' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'payable.read')) return <AccessDenied />;
  const { id } = await params;
  const api = await serverApi();
  const payment = await loadDocument(
    api.GET('/api/v1/vendor-payments/{id}', { params: { path: { id } } }),
  );
  const { journal, order } = payment;
  return (
    <>
      <PageHeader
        title={`${PAYMENT_KINDS[payment.kind]} ${payment.paymentNo}`}
        action={
          <DocumentActions>
            {payment.commands.includes('update') && (
              <Button variant="outlined" href={`/utang/pembayaran/${id}/ubah`}>
                Ubah
              </Button>
            )}
            <PaymentActions payment={payment} />
          </DocumentActions>
        }
      />
      <DocumentLayout
        side={
          <ApprovalPanel
            docNo={payment.paymentNo}
            title={payment.vendor.name}
            approvals={payment.approvals}
            decidableStepId={payment.decidableStepId}
          />
        }
      >
        <FactList
          facts={[
            [
              'Status',
              <DocumentChip key="status" status={payment.status} labels={PAYMENT_STATUSES} />,
            ],
            ['Vendor', payment.vendor.name],
            ['Business Unit', payment.businessUnit.name],
            ['Jumlah', formatRupiah(payment.amount)],
            ...(payment.remaining !== null
              ? [['Belum dipotong dari faktur', formatRupiah(payment.remaining)] as const]
              : []),
            ...(order
              ? [
                  [
                    'Untuk PO',
                    <Link key="order" href={`/pembelian/po/${order.id}`}>
                      {order.docNo}
                    </Link>,
                  ] as const,
                ]
              : []),
            ['Dibayar dari', payment.bankAccount.name],
            [
              'Dibayar',
              payment.paymentDate
                ? `${formatDate(payment.paymentDate)}, ${payment.reference}`
                : 'Belum',
            ],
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
            ['Catatan', payment.notes ?? '-'],
            ['Dibuat', `${payment.createdBy}, ${formatDateTime(payment.createdAt)}`],
          ]}
        />
        {payment.lines.length > 0 && (
          <>
            <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
              Faktur yang dibayar
            </Typography>
            <DataTable
              rows={payment.lines}
              rowKey={(line) => line.invoice.id}
              emptyText=""
              columns={[
                {
                  header: 'Faktur',
                  render: (line) => (
                    <Link href={`/utang/faktur/${line.invoice.id}`}>{line.invoice.docNo}</Link>
                  ),
                },
                { header: 'Faktur vendor', render: (line) => line.vendorInvoiceNo },
                { header: 'Jatuh tempo', render: (line) => formatDate(line.dueDate) },
                {
                  header: 'Sisa utang',
                  align: 'right',
                  render: (line) => formatRupiah(line.outstanding),
                },
                { header: 'Dibayar', align: 'right', render: (line) => formatRupiah(line.amount) },
              ]}
            />
          </>
        )}
      </DocumentLayout>
    </>
  );
}
