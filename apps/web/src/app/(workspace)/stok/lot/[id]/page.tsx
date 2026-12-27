import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { DocumentActions } from '@/components/document-actions';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { DecideButton } from '@/features/quality/decide-button';
import { InspectionHistory } from '@/features/quality/inspection-history';
import { LotChip } from '@/features/stock/lot-chip';
import { LotStatusForm } from '@/features/stock/lot-status-form';
import { formatDateTime, formatDecimal } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Lot' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'stock.read')) return <AccessDenied />;

  const { id } = await params;
  const api = await serverApi();
  const { data: lot, response } = await api.GET('/api/v1/lots/{id}', { params: { path: { id } } });
  if (response.status === 404 || response.status === 400) notFound();
  if (!lot) throw new Error('Gagal memuat lot');
  const quality = can(user, 'inspection.read')
    ? await loadDocument(api.GET('/api/v1/lots/{id}/inspections', { params: { path: { id } } }))
    : null;

  return (
    <>
      <PageHeader
        title={`Lot ${lot.lotNo}`}
        action={
          <DocumentActions>
            {quality?.commands.includes('change') && <LotStatusForm lot={lot} />}
            {quality?.commands.includes('inspect') && (
              <Button variant="contained" href={`/stok/lot/${id}/uji`}>
                Catat hasil uji
              </Button>
            )}
            {lot.qualityStatus === 'REWORK' && quality?.produced && can(user, 'job.create') && (
              <Button variant="contained" href={`/produksi/job/baru?lot=${id}`}>
                Buat Job rework
              </Button>
            )}
            {quality?.commands.includes('decide') && quality.inspections[0] && (
              <DecideButton inspection={quality.inspections[0]} />
            )}
          </DocumentActions>
        }
      />
      <FactList
        facts={[
          ['Status mutu', <LotChip key="status" status={lot.qualityStatus} />],
          ['Item', `${lot.item.code} ${lot.item.name}`],
          ['Saldo', `${formatDecimal(lot.qtyOnHand)} ${lot.item.uom}`],
          ['Dibuat', formatDateTime(lot.createdAt)],
        ]}
      />
      {quality && (
        <>
          <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
            Hasil uji
          </Typography>
          <InspectionHistory lot={quality} uom={lot.item.uom} />
        </>
      )}
      <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
        Riwayat status
      </Typography>
      <DataTable
        rows={lot.history.map((change, index) => ({ ...change, index }))}
        rowKey={(row) => String(row.index)}
        emptyText="Status belum pernah diubah."
        columns={[
          { header: 'Waktu', render: (row) => formatDateTime(row.createdAt) },
          { header: 'Dari', render: (row) => <LotChip status={row.oldStatus} /> },
          { header: 'Menjadi', render: (row) => <LotChip status={row.newStatus} /> },
          { header: 'Oleh', render: (row) => row.changedBy },
          { header: 'Catatan', render: (row) => row.note ?? '-' },
        ]}
      />
    </>
  );
}
