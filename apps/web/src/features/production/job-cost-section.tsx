import 'server-only';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { DataTable } from '@/components/data-table';
import { FactList } from '@/components/fact-list';
import { can, requireUser } from '@/features/auth/current-user';
import { COST_TYPES } from '@/features/sales/types';
import { formatDate, formatRupiah } from '@/lib/format';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';
import { JobCostActions } from './job-cost-actions';
import type { Job } from './types';

const difference = (actual: string, estimate: string) =>
  formatRupiah((Number(actual) - Number(estimate)).toFixed(2));

/** Biaya estimasi dan aktual per jenis, serta ke mana selisihnya dibagi saat Job ditutup. */
export async function JobCostSection({ job }: { job: Job }) {
  const user = await requireUser();
  if (!can(user, 'job-cost.read')) return null;
  const api = await serverApi();
  const cost = await loadDocument(
    api.GET('/api/v1/jobs/{id}/cost', { params: { path: { id: job.id } } }),
  );
  const { closing } = cost;
  const rows = [
    ...cost.lines
      .filter(
        ({ standard, estimate, actual }) =>
          Number(standard) !== 0 || Number(estimate) !== 0 || Number(actual) !== 0,
      )
      .map(({ costType, ...line }) => ({ ...line, label: COST_TYPES[costType] })),
    { label: 'Jumlah', standard: cost.standard, estimate: cost.estimate, actual: cost.actual },
  ];
  return (
    <>
      <Typography component="h2" variant="h6" sx={{ mt: 3 }}>
        Biaya
      </Typography>
      <Stack direction="row" spacing={1} useFlexGap sx={{ my: 1, flexWrap: 'wrap' }}>
        <JobCostActions job={{ id: job.id, docNo: job.jobNo }} cost={cost} />
      </Stack>
      <DataTable
        rows={rows}
        rowKey={(line) => line.label}
        emptyText=""
        columns={[
          { header: 'Jenis biaya', render: (line) => line.label },
          {
            header: 'Standar',
            align: 'right',
            render: (line) => (line.standard ? formatRupiah(line.standard) : '-'),
          },
          { header: 'Estimasi', align: 'right', render: (line) => formatRupiah(line.estimate) },
          { header: 'Aktual', align: 'right', render: (line) => formatRupiah(line.actual) },
          {
            header: 'Selisih',
            align: 'right',
            render: (line) => difference(line.actual, line.estimate),
          },
        ]}
      />
      <FactList
        facts={[
          ['Nilai hasil di stok, estimasi', formatRupiah(cost.received)],
          ['Saldo barang dalam proses', formatRupiah(cost.wip)],
          ...(closing
            ? [
                ['Ditutup', `${formatDate(closing.closingDate)} oleh ${closing.closedBy}`] as const,
                ['Selisih yang dibagi', formatRupiah(closing.variance)] as const,
                ['Ke nilai persediaan', formatRupiah(closing.stockAmount)] as const,
                ['Ke Job pemakai', formatRupiah(closing.otherJobAmount)] as const,
                ['Ke harga pokok penjualan', formatRupiah(closing.cogsAmount)] as const,
              ]
            : []),
          ...(closing?.reopenReason
            ? [['Diminta dibuka kembali', closing.reopenReason] as const]
            : []),
        ]}
      />
    </>
  );
}
