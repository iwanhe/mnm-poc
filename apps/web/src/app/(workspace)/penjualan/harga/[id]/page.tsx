import Button from '@mui/material/Button';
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
import { PriceAgreementActions } from '@/features/sales/price-agreement-actions';
import { PRICE_KINDS, PRICE_STATUSES, SALES_TYPES } from '@/features/sales/types';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { formatDate, formatDateTime, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Price list dan agreement' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'price-agreement.read')) return <AccessDenied />;

  const { id } = await params;
  const api = await serverApi();
  const record = await loadDocument(
    api.GET('/api/v1/price-agreements/{id}', { params: { path: { id } } }),
  );
  const agreement = record.kind === 'AGREEMENT';
  const { commands } = record;

  return (
    <>
      <PageHeader
        title={record.docNo}
        action={
          <DocumentActions>
            {commands.includes('update') && (
              <Button variant="outlined" href={`/penjualan/harga/${id}/ubah`}>
                Ubah
              </Button>
            )}
            <PriceAgreementActions record={record} />
            {commands.includes('order') && (
              <Button variant="contained" href={`/penjualan/so/baru?agreement=${id}`}>
                Buat Sales Order
              </Button>
            )}
          </DocumentActions>
        }
      />
      <DocumentLayout
        side={
          <ApprovalPanel
            docNo={record.docNo}
            title={PRICE_KINDS[record.kind]}
            approvals={record.approvals}
            decidableStepId={record.decidableStepId}
          />
        }
      >
        <FactList
          facts={[
            [
              'Status',
              <DocumentChip key="status" status={record.status} labels={PRICE_STATUSES} />,
            ],
            ['Jenis', PRICE_KINDS[record.kind]],
            ['Customer', record.customer?.name ?? 'Semua customer'],
            ['Tipe penjualan', SALES_TYPES[record.salesType]],
            ['Berlaku mulai', formatDate(record.validFrom)],
            [
              'Berlaku sampai',
              record.validUntil ? formatDate(record.validUntil) : 'Sampai ada harga baru',
            ],
            ...(agreement
              ? ([
                  ['PO atau kontrak', record.customerPo ?? '-'],
                  ['Termin pembayaran', record.paymentTerm?.name ?? '-'],
                ] as const)
              : []),
            ['Dibuat', `${record.createdBy}, ${formatDateTime(record.createdAt)}`],
            ['Catatan', record.notes ?? '-'],
          ]}
        />
        <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
          Harga, tanpa PPN
        </Typography>
        <DataTable
          rows={record.lines}
          rowKey={(line) => line.id}
          emptyText=""
          columns={[
            { header: 'Item', render: (line) => <ItemCell item={line.item} /> },
            {
              header: 'Harga',
              align: 'right',
              render: (line) => `${formatRupiah(line.unitPrice)} per ${line.item.uom}`,
            },
            ...(agreement
              ? [
                  {
                    header: 'Batas qty',
                    align: 'right' as const,
                    render: (line: (typeof record.lines)[number]) =>
                      line.maxQty ? formatDecimal(line.maxQty) : 'Tidak dibatasi',
                  },
                ]
              : []),
            {
              header: 'Sudah dipesan',
              align: 'right',
              render: (line) => formatDecimal(line.orderedQty),
            },
          ]}
        />
      </DocumentLayout>
    </>
  );
}
