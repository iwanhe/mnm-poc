import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { DataTable } from '@/components/data-table';
import { formatDateTime, formatMonth, formatRupiah } from '@/lib/format';
import { MonthEndButton } from './month-end-button';
import { COST_POOLS, type MonthEndUnit } from './types';

/** Proses akhir bulan satu BU: yang akan dibukukan, dan yang sudah. */
export function MonthEndPanel({ periodId, unit }: { periodId: string; unit: MonthEndUnit }) {
  const { businessUnit, costs, projects, runs, canRun } = unit;
  const problems = costs.flatMap(({ problem }) => problem ?? []);
  return (
    <Box component="section" sx={{ mt: 4 }}>
      <Stack
        direction="row"
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1 }}
      >
        <Typography component="h2" variant="h6">
          {businessUnit.name}
        </Typography>
        {canRun && problems.length === 0 && (
          <MonthEndButton periodId={periodId} unit={businessUnit} />
        )}
      </Stack>
      {problems.map((problem) => (
        <Alert key={problem} severity="warning" sx={{ mb: 1 }}>
          {problem}
        </Alert>
      ))}
      <DataTable
        rows={costs}
        rowKey={(row) => row.costType}
        emptyText=""
        columns={[
          { header: 'Biaya', render: (row) => COST_POOLS[row.costType] },
          { header: 'Tercatat', align: 'right', render: (row) => formatRupiah(row.actual) },
          {
            header: 'Terserap lewat jam',
            align: 'right',
            render: (row) => formatRupiah(row.absorbed),
          },
          { header: 'Sudah dibagi', align: 'right', render: (row) => formatRupiah(row.allocated) },
          { header: 'Belum dibagi', align: 'right', render: (row) => formatRupiah(row.remaining) },
        ]}
      />
      {projects.length > 0 && (
        <Box sx={{ mt: 2 }}>
          <DataTable
            rows={projects}
            rowKey={(row) => row.project.id}
            emptyText=""
            columns={[
              {
                header: 'Proyek',
                render: (row) => (
                  <>
                    <Link href={`/proyek/${row.project.id}`} sx={{ whiteSpace: 'nowrap' }}>
                      {row.project.docNo}
                    </Link>{' '}
                    {row.name}
                  </>
                ),
              },
              {
                header: 'Nilai kontrak',
                align: 'right',
                render: (row) => formatRupiah(row.contractPrice),
              },
              { header: 'Biaya aktual', align: 'right', render: (row) => formatRupiah(row.actual) },
              {
                header: 'EAC',
                align: 'right',
                render: (row) =>
                  `${formatRupiah(row.eac)} (${row.estimatedAt ? formatMonth(row.estimatedAt) : 'dari anggaran'})`,
              },
              {
                header: 'Selesai',
                align: 'right',
                render: (row) => `${row.completion.replace('.', ',')}%`,
              },
              {
                header: 'Pendapatan diakui',
                align: 'right',
                render: (row) => formatRupiah(row.revenue),
              },
              {
                header: 'Belum dibukukan',
                align: 'right',
                render: (row) => formatRupiah(row.revenueChange),
              },
              {
                header: 'Cadangan rugi',
                align: 'right',
                render: (row) => formatRupiah(row.provision),
              },
            ]}
          />
        </Box>
      )}
      {runs.map((run) => (
        <Typography key={run.id} variant="body2" sx={{ mt: 1 }}>
          Dibukukan {run.createdBy}, {formatDateTime(run.createdAt)}:{' '}
          {run.journals.map(({ id, docNo }, index) => (
            <span key={id}>
              {index > 0 && ', '}
              <Link href={`/keuangan/jurnal/${id}`}>{docNo}</Link>
            </span>
          ))}
        </Typography>
      ))}
    </Box>
  );
}
