import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { DataTable } from '@/components/data-table';
import { formatRupiah } from '@/lib/format';
import type { PeriodClosing } from './types';

/** Yang harus beres sebelum periode ditutup. Masalahnya ditampilkan lebih dulu. */
export function ClosingChecklist({ closing }: { closing: PeriodClosing }) {
  const rows = closing.checks
    .map((check, index) => ({ ...check, key: String(index) }))
    .sort((a, b) => Number(a.problem === null) - Number(b.problem === null));
  const problems = rows.filter(({ problem }) => problem !== null).length;
  const total = problems + closing.hiddenProblems;
  return (
    <Box component="section" sx={{ mt: 3 }}>
      <Typography component="h2" variant="h6" sx={{ mb: 1 }}>
        Checklist penutupan
      </Typography>
      <Alert severity={total > 0 ? 'warning' : 'success'} sx={{ mb: 1 }}>
        {total > 0
          ? `${total} hal belum beres${
              closing.hiddenProblems > 0
                ? `, ${closing.hiddenProblems} di antaranya di BU lain`
                : ''
            }.`
          : 'Semua buku pembantu cocok dengan buku besar.'}
      </Alert>
      <DataTable
        rows={rows}
        rowKey={(row) => row.key}
        emptyText="Belum ada transaksi yang perlu diperiksa."
        columns={[
          { header: 'Yang diperiksa', render: (row) => row.name },
          { header: 'BU', render: (row) => row.businessUnit?.code ?? 'Semua' },
          { header: 'Dokumen', align: 'right', render: (row) => amount(row.subledger) },
          { header: 'Buku besar', align: 'right', render: (row) => amount(row.ledger) },
          {
            header: 'Hasil',
            render: (row) => (
              <Typography
                component="span"
                variant="body2"
                sx={{ color: row.problem ? 'warning.dark' : 'success.dark' }}
              >
                {row.problem ?? 'Beres'}
              </Typography>
            ),
          },
        ]}
      />
    </Box>
  );
}

const amount = (value: string | null) => (value === null ? '-' : formatRupiah(value));
