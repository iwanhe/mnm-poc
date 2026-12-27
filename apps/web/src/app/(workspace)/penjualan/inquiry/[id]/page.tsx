import Button from '@mui/material/Button';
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
import { CloseInquiryButton } from '@/features/sales/inquiry-actions';
import { INQUIRY_STATUSES, QUOTATION_STATUSES, SALES_TYPES } from '@/features/sales/types';
import { formatDate, formatDateTime, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Inquiry' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'inquiry.read')) return <AccessDenied />;

  const { id } = await params;
  const api = await serverApi();
  const inquiry = await loadDocument(
    api.GET('/api/v1/inquiries/{id}', { params: { path: { id } } }),
  );
  const { commands } = inquiry;

  return (
    <>
      <PageHeader
        title={inquiry.inquiryNo}
        action={
          <DocumentActions>
            {commands.includes('close') && <CloseInquiryButton inquiry={inquiry} />}
            {commands.includes('update') && (
              <Button variant="outlined" href={`/penjualan/inquiry/${id}/ubah`}>
                Ubah
              </Button>
            )}
            {commands.includes('quote') && (
              <Button variant="contained" href={`/penjualan/quotation/baru?inquiry=${id}`}>
                Buat quotation
              </Button>
            )}
          </DocumentActions>
        }
      />
      <FactList
        facts={[
          [
            'Status',
            <DocumentChip key="status" status={inquiry.status} labels={INQUIRY_STATUSES} />,
          ],
          ...(inquiry.closeReason ? [['Alasan ditutup', inquiry.closeReason] as const] : []),
          ['Customer', inquiry.customer.name],
          ['Tipe penjualan', SALES_TYPES[inquiry.salesType]],
          ['Dibutuhkan', inquiry.needDate ? formatDate(inquiry.needDate) : '-'],
          ['Dicatat', `${inquiry.createdBy}, ${formatDateTime(inquiry.createdAt)}`],
          ['Catatan', inquiry.notes ?? '-'],
          ...(can(user, 'quotation.read')
            ? [
                [
                  'Quotation',
                  inquiry.quotations.length === 0 ? (
                    '-'
                  ) : (
                    <Stack key="quotations">
                      {inquiry.quotations.map((quotation) => (
                        <Link key={quotation.id} href={`/penjualan/quotation/${quotation.id}`}>
                          {quotation.docNo} (
                          {QUOTATION_STATUSES[
                            quotation.status as keyof typeof QUOTATION_STATUSES
                          ].toLowerCase()}
                          )
                        </Link>
                      ))}
                    </Stack>
                  ),
                ] as const,
              ]
            : []),
        ]}
      />
      <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
        Yang diminta
      </Typography>
      <DataTable
        rows={inquiry.lines}
        rowKey={(line) => line.id}
        emptyText=""
        columns={[
          {
            header: 'Spesifikasi',
            render: (line) => (
              <>
                <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>
                  {line.description}
                </Typography>
                {line.item && (
                  <Typography variant="body2" color="textSecondary">
                    {line.item.code} {line.item.name}
                  </Typography>
                )}
              </>
            ),
          },
          {
            header: 'Qty',
            align: 'right',
            render: (line) => `${formatDecimal(line.qty)} ${line.uom.code}`,
          },
          {
            header: 'Recipe',
            render: (line) =>
              line.estimable ? 'Ada' : line.item ? 'Belum disetujui' : 'Belum ada kode item',
          },
          ...(can(user, 'estimate.read')
            ? [
                {
                  header: 'Estimasi biaya',
                  render: (line: (typeof inquiry.lines)[number]) =>
                    line.estimates.length === 0 ? (
                      '-'
                    ) : (
                      <Stack component="span">
                        {line.estimates.map((estimate) => (
                          <Link key={estimate.id} href={`/penjualan/estimasi/${estimate.id}`}>
                            {estimate.docNo}, {formatRupiah(estimate.totalCost)}
                          </Link>
                        ))}
                      </Stack>
                    ),
                },
              ]
            : []),
        ]}
        actions={
          commands.includes('estimate')
            ? (line) =>
                line.estimable && (
                  <Button
                    size="small"
                    aria-label={`Hitung biaya ${line.description}`}
                    href={`/penjualan/estimasi/baru?inquiry=${id}&baris=${line.id}`}
                  >
                    Hitung biaya
                  </Button>
                )
            : undefined
        }
      />
    </>
  );
}
