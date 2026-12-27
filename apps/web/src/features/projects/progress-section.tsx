import 'server-only';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { DataTable } from '@/components/data-table';
import { DocumentChip } from '@/components/document-chip';
import { formatDate, formatDecimal, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';
import { CLAIM_STATUSES } from './types';

/** Progres yang disetujui customer, dan klaim yang menjadi dasar tagihannya. */
export async function ProgressSection({ projectId }: { projectId: string }) {
  const api = await serverApi();
  const progress = await loadDocument(
    api.GET('/api/v1/projects/{id}/progress', { params: { path: { id: projectId } } }),
  );
  const { lines, claims, canSetAmounts, canClaim } = progress;
  const divided = lines.some((line) => Number(line.contractAmount) > 0);
  if (!divided && !canSetAmounts && claims.length === 0) return null;
  return (
    <>
      <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
        Progres dan klaim
      </Typography>
      <Typography variant="body2">
        {divided
          ? `Disetujui customer ${formatDecimal(progress.pct)}%, senilai ${formatRupiah(progress.accepted)}. Retensi yang ditahan ${formatRupiah(progress.retained)}.`
          : 'Bagi nilai kontrak ke setiap pekerjaan dulu, supaya progresnya bisa diklaim.'}
      </Typography>
      {(canSetAmounts || canClaim) && (
        <Stack direction="row" spacing={1} sx={{ my: 1 }}>
          {canSetAmounts && lines.length > 0 && (
            <Button variant="outlined" href={`/proyek/${projectId}/nilai-kontrak`}>
              Bagi nilai kontrak
            </Button>
          )}
          {canClaim && (
            <Button variant="outlined" href={`/proyek/${projectId}/klaim`}>
              Buat klaim
            </Button>
          )}
        </Stack>
      )}
      {divided && (
        <DataTable
          rows={lines}
          rowKey={(line) => line.wbsId}
          emptyText=""
          columns={[
            { header: 'Pekerjaan', render: (line) => `${line.code} ${line.name}` },
            {
              header: 'Nilai kontrak',
              align: 'right',
              render: (line) => formatRupiah(line.contractAmount),
            },
            { header: 'Selesai', align: 'right', render: (line) => `${formatDecimal(line.pct)}%` },
            {
              header: 'Nilai disetujui',
              align: 'right',
              render: (line) => formatRupiah(line.accepted),
            },
          ]}
        />
      )}
      {claims.length > 0 && (
        <Box sx={{ mt: 3 }}>
          <DataTable
            rows={claims}
            rowKey={(claim) => claim.id}
            emptyText=""
            columns={[
              {
                header: 'Klaim',
                render: (claim) => <Link href={`/proyek/klaim/${claim.id}`}>{claim.claimNo}</Link>,
              },
              { header: 'Per tanggal', render: (claim) => formatDate(claim.claimDate) },
              { header: 'Uraian', render: (claim) => claim.description },
              {
                header: 'Nilai',
                align: 'right',
                render: (claim) => formatRupiah(claim.grossAmount),
              },
              {
                header: 'Retensi',
                align: 'right',
                render: (claim) => formatRupiah(claim.retentionAmount),
              },
              {
                header: 'Status',
                render: (claim) => <DocumentChip status={claim.status} labels={CLAIM_STATUSES} />,
              },
            ]}
          />
        </Box>
      )}
    </>
  );
}
