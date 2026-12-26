import Box from '@mui/material/Box';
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
import { CountActions } from '@/features/stock/count-actions';
import { COUNT_STATUSES, type StockCount } from '@/features/stock/count-types';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { placeName } from '@/features/stock/types';
import { formatDateTime, formatDecimal, formatMonth, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Stock opname' };

type Line = StockCount['lines'][number];

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'stock-count.read')) return <AccessDenied />;

  const { id } = await params;
  const api = await serverApi();
  const count = await loadDocument(
    api.GET('/api/v1/stock-counts/{id}', { params: { path: { id } } }),
  );
  const { lines } = count;
  const counted = lines.filter((line) => line.countedQty !== null).length;
  const different = lines.filter((line) => line.varianceQty && line.varianceQty !== '0').length;

  return (
    <>
      <PageHeader
        title={count.countNo}
        action={
          <DocumentActions>
            <CountActions count={count} />
            {count.commands.includes('enter') && (
              <Button variant="contained" href={`/stok/opname/${id}/hitung`}>
                Isi hasil hitung
              </Button>
            )}
          </DocumentActions>
        }
      />
      <DocumentLayout
        side={
          <ApprovalPanel
            docNo={count.countNo}
            title={`Opname ${count.warehouse.name} ${formatMonth(count.month)}`}
            approvals={count.approvals}
            decidableStepId={count.decidableStepId}
          />
        }
      >
        <FactList
          facts={[
            ['Status', <DocumentChip key="status" status={count.status} labels={COUNT_STATUSES} />],
            ['Bulan', formatMonth(count.month)],
            ['Gudang', count.warehouse.name],
            ['Lokasi', count.location?.name ?? 'Semua lokasi gudang'],
            ['Snapshot', count.snapshotAt ? formatDateTime(count.snapshotAt) : 'Belum diambil'],
            ['Berita acara', count.baNo ?? '-'],
            ...(lines.length > 0
              ? [
                  [
                    'Kemajuan',
                    `${counted} dari ${lines.length} baris dihitung, ${different} selisih`,
                  ] as const,
                ]
              : []),
          ]}
        />
      </DocumentLayout>
      {lines.length > 0 && (
        <Box sx={{ mt: 3 }}>
          <DataTable
            rows={lines}
            rowKey={(line) => line.id}
            emptyText=""
            columns={[
              // Nomor tag lengkap diawali nomor opname, yang sudah tampil sebagai judul.
              { header: 'Tag', render: (line) => line.tagNo.slice(count.countNo.length + 1) },
              { header: 'Item', render: (line) => <ItemCell item={line.balance.item} /> },
              { header: 'Lokasi', render: (line) => placeName(line.balance) },
              { header: 'Lot', render: (line) => line.balance.lot?.lotNo ?? '-' },
              { header: 'Pemilik', render: (line) => line.balance.owner?.name ?? 'Perusahaan' },
              { header: 'Sistem', align: 'right', render: (line) => formatDecimal(line.systemQty) },
              {
                header: 'Hitung',
                align: 'right',
                render: (line) => (line.countedQty === null ? '-' : formatDecimal(line.countedQty)),
              },
              { header: 'Selisih', align: 'right', render: (line) => <Variance line={line} /> },
              ...(can(user, 'stock-value.read')
                ? [
                    {
                      header: 'Nilai selisih',
                      align: 'right' as const,
                      render: (line: Line) =>
                        line.varianceValue ? formatRupiah(line.varianceValue) : '-',
                    },
                  ]
                : []),
              { header: 'Catatan', render: (line) => line.varianceNote ?? '-' },
            ]}
          />
        </Box>
      )}
    </>
  );
}

function Variance({ line: { varianceQty } }: { line: Line }) {
  if (varianceQty === null) return '-';
  const differs = varianceQty !== '0';
  return (
    <Typography
      component="span"
      variant="body2"
      color={differs ? 'error' : 'textPrimary'}
      sx={{ fontWeight: differs ? 600 : 400 }}
    >
      {varianceQty.startsWith('-') || !differs ? '' : '+'}
      {formatDecimal(varianceQty)}
    </Typography>
  );
}
