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
import { QuotationActions } from '@/features/sales/quotation-actions';
import { QUOTATION_STATUSES, SALES_TYPES } from '@/features/sales/types';
import { formatDate, formatDateTime, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Quotation' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'quotation.read')) return <AccessDenied />;

  const { id } = await params;
  const api = await serverApi();
  const quotation = await loadDocument(
    api.GET('/api/v1/quotations/{id}', { params: { path: { id } } }),
  );

  return (
    <>
      <PageHeader
        title={quotation.quotationNo}
        action={
          <DocumentActions>
            {quotation.commands.includes('update') && (
              <Button variant="outlined" href={`/penjualan/quotation/${id}/ubah`}>
                Ubah
              </Button>
            )}
            <QuotationActions quotation={quotation} />
            {quotation.commands.includes('order') && (
              <Button variant="contained" href={`/penjualan/so/baru?quotation=${id}`}>
                Buat Sales Order
              </Button>
            )}
          </DocumentActions>
        }
      />
      <DocumentLayout
        side={
          <ApprovalPanel
            docNo={quotation.quotationNo}
            title={quotation.customer.name}
            approvals={quotation.approvals}
            decidableStepId={quotation.decidableStepId}
          />
        }
      >
        <FactList
          facts={[
            [
              'Status',
              <DocumentChip key="status" status={quotation.status} labels={QUOTATION_STATUSES} />,
            ],
            ...(quotation.respondedAt
              ? [
                  [
                    'Jawaban customer',
                    `${quotation.response}\n${formatDateTime(quotation.respondedAt)}`,
                  ] as const,
                ]
              : []),
            ['Customer', quotation.customer.name],
            ['Tipe penjualan', SALES_TYPES[quotation.salesType]],
            [
              'Inquiry',
              <Link key="inquiry" href={`/penjualan/inquiry/${quotation.inquiry.id}`}>
                {quotation.inquiry.docNo}
              </Link>,
            ],
            ...(quotation.additionalProject
              ? [
                  [
                    'Tambahan untuk proyek',
                    can(user, 'project.read') ? (
                      <Link key="addition" href={`/proyek/${quotation.additionalProject.id}`}>
                        {quotation.additionalProject.docNo}
                      </Link>
                    ) : (
                      quotation.additionalProject.docNo
                    ),
                  ] as const,
                ]
              : []),
            ...(quotation.project ? [['Proyek', quotation.project.docNo] as const] : []),
            ['Berlaku sampai', formatDate(quotation.validUntil)],
            ['Termin pembayaran', quotation.paymentTerm.name],
            ['Dibuat', `${quotation.createdBy}, ${formatDateTime(quotation.createdAt)}`],
            ['Catatan', quotation.notes ?? '-'],
            ['Nilai, tanpa PPN', formatRupiah(quotation.amount)],
            ['Biaya', formatRupiah(quotation.cost)],
            [
              'Margin',
              `${formatRupiah(quotation.margin)} (${formatDecimal(quotation.marginPct)}%)`,
            ],
          ]}
        />
        <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
          Yang ditawarkan
        </Typography>
        <DataTable
          rows={quotation.lines}
          rowKey={(line) => line.inquiryLineId}
          emptyText=""
          columns={[
            {
              header: 'Spesifikasi',
              render: (line) => (
                <>
                  <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>
                    {line.description}
                  </Typography>
                  <Typography variant="body2" color="textSecondary">
                    {line.estimate ? (
                      <Link href={`/penjualan/estimasi/${line.estimate.id}`}>
                        {line.estimate.docNo}
                      </Link>
                    ) : (
                      `Dasar biaya: ${line.costNote}`
                    )}
                  </Typography>
                </>
              ),
            },
            {
              header: 'Qty',
              align: 'right',
              render: (line) => `${formatDecimal(line.qty)} ${line.uom}`,
            },
            {
              header: 'Sudah dipesan',
              align: 'right',
              render: (line) => formatDecimal(line.orderedQty),
            },
            { header: 'Harga', align: 'right', render: (line) => formatRupiah(line.unitPrice) },
            { header: 'Nilai', align: 'right', render: (line) => formatRupiah(line.amount) },
            {
              header: 'Margin',
              align: 'right',
              render: (line) => `${formatDecimal(line.marginPct)}%`,
            },
          ]}
          actions={
            can(user, 'job.create') && ['SENT', 'ACCEPTED'].includes(quotation.status)
              ? (line) =>
                  line.estimate && (
                    <Button
                      size="small"
                      aria-label={`Buat proof ${line.description}`}
                      href={`/produksi/job/baru?quotation=${id}&baris=${line.id}`}
                    >
                      Buat proof
                    </Button>
                  )
              : undefined
          }
        />
      </DocumentLayout>
    </>
  );
}
