'use client';

import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDate, formatRupiah } from '@/lib/format';
import type { Reconciliation } from './types';

interface Row {
  id: string;
  date: string;
  title: string;
  detail: string;
  amount: string;
}

/** Mutasi bank di kiri dan jurnal di kanan. Dicentang di kedua sisi sampai jumlahnya sama. */
export function MatchBoard({ data }: { data: Reconciliation }) {
  const router = useRouter();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<string>();
  const [pending, setPending] = useState(false);
  const lines: Row[] = data.statementLines.map((line) => ({
    ...line,
    title: line.description,
    detail: line.reference ?? '',
  }));
  const entries: Row[] = data.entries.map((entry) => ({
    ...entry,
    title: entry.description ?? `Transaksi ${entry.businessUnit.name}`,
    detail: `${entry.journal.docNo}, ${entry.businessUnit.name}`,
  }));
  const picked = (rows: Row[]) => rows.filter(({ id }) => chosen.has(id));
  const total = (rows: Row[]) => picked(rows).reduce((sum, { amount }) => sum + cents(amount), 0);
  const gap = total(lines) - total(entries);

  function toggle(id: string) {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  }

  async function match() {
    setProblem(undefined);
    setPending(true);
    const outcome = await outcomeOf(
      browserApi.POST('/api/v1/bank-accounts/{id}/matches', {
        params: { path: { id: data.bankAccount.id } },
        body: {
          statementLineIds: picked(lines).map(({ id }) => id),
          journalLineIds: picked(entries).map(({ id }) => id),
        },
      }),
    );
    setPending(false);
    if (!outcome.ok) return setProblem(outcome.problem);
    setChosen(new Set());
    router.refresh();
  }

  return (
    <>
      <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { md: '1fr 1fr' }, mt: 3 }}>
        {(
          [
            ['Mutasi bank yang belum ada jurnalnya', lines],
            ['Jurnal yang belum ada mutasinya', entries],
          ] as const
        ).map(([title, rows]) => (
          <section key={title}>
            <Typography component="h2" variant="h6">
              {title} ({rows.length})
            </Typography>
            {rows.length === 0 && <Typography sx={{ py: 2 }}>Tidak ada.</Typography>}
            {rows.map((row) => (
              <Box key={row.id} sx={{ borderBottom: 1, borderColor: 'divider', py: 0.5 }}>
                <FormControlLabel
                  disabled={!data.canManage || pending}
                  control={
                    <Checkbox
                      size="small"
                      checked={chosen.has(row.id)}
                      onChange={() => toggle(row.id)}
                    />
                  }
                  slotProps={{ typography: { component: 'div', sx: { width: '100%' } } }}
                  sx={{ width: '100%', mr: 0 }}
                  label={
                    <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 2 }}>
                      <div>
                        <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                          {row.title}
                        </Typography>
                        <Typography variant="body2" color="textSecondary">
                          {[formatDate(row.date), row.detail].filter(Boolean).join(', ')}
                        </Typography>
                      </div>
                      <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>
                        {formatRupiah(row.amount)}
                      </Typography>
                    </Stack>
                  }
                />
              </Box>
            ))}
          </section>
        ))}
      </Box>
      {chosen.size > 0 && (
        <Paper elevation={4} sx={{ position: 'sticky', bottom: 8, mt: 2, p: 2 }}>
          {problem && (
            <Alert severity="error" sx={{ mb: 1 }}>
              {problem}
            </Alert>
          )}
          <Stack
            direction="row"
            sx={{ gap: 2, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <Typography variant="body2">
              Mutasi {rupiahOf(total(lines))}, jurnal {rupiahOf(total(entries))}
              {gap !== 0 && `, beda ${rupiahOf(gap)}`}
            </Typography>
            <Button
              variant="contained"
              loading={pending}
              disabled={gap !== 0 || chosen.size < 2}
              onClick={match}
            >
              Cocokkan
            </Button>
          </Stack>
        </Paper>
      )}
    </>
  );
}

/** Dihitung dalam sen, supaya penjumlahannya tepat. */
const cents = (amount: string) => Math.round(Number(amount) * 100);
const rupiahOf = (value: number) => formatRupiah((value / 100).toFixed(2));
