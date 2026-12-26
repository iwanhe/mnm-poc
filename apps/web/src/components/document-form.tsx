'use client';

import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import type { Outcome } from '@/lib/api-problem';
import { attempt, type FormValues, readForm } from '@/lib/form-values';
import { Field, type FormField } from './form-field';

interface Props<L> {
  fields: FormField[];
  /** Isian satu baris. Tanpa argumen berarti baris baru. */
  lineFields: (line?: L) => FormField[];
  /** Baris yang sudah tersimpan, saat mengubah dokumen. */
  lines?: L[];
  /** Baris berasal dari dokumen lain, jadi tidak bisa ditambah. `removable`: masih bisa dihapus. */
  fixedLines?: boolean | 'removable';
  save: (values: FormValues, lines: FormValues[]) => Promise<Outcome<unknown>>;
  /** Alamat setelah tersimpan, dari jawaban API. */
  nextPath: (data: unknown) => string;
  cancelPath: string;
}

const grid = {
  display: 'grid',
  gap: 2,
  gridTemplateColumns: { sm: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' },
};

/** Form satu halaman untuk dokumen yang punya baris. */
export function DocumentForm<L>(props: Props<L>) {
  const { fields, lineFields, lines, fixedLines, save, nextPath, cancelPath } = props;
  const router = useRouter();
  const [rows, setRows] = useState(() =>
    (lines ?? [undefined]).map((line, key) => ({ key, line })),
  );
  const [problem, setProblem] = useState<{ message: string; fields: Record<string, string> }>();
  const [pending, setPending] = useState(false);
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setProblem(undefined);
    setPending(true);
    const outcome = await attempt(() =>
      save(
        readForm(form, idempotencyKey),
        rows.map((_, index) => readForm(form, idempotencyKey, `lines.${index}.`)),
      ),
    );
    if (outcome.ok) {
      router.push(nextPath(outcome.data));
      router.refresh();
      return;
    }
    setPending(false);
    setProblem({ message: outcome.problem, fields: outcome.fields ?? {} });
    window.scrollTo({ top: 0 });
  }

  const render = (field: FormField, prefix = '') => (
    <Box
      key={field.name}
      sx={{
        display: field.type === 'hidden' ? 'none' : 'grid',
        ...(field.wide && { gridColumn: '1 / -1' }),
      }}
    >
      <Field
        field={{ ...field, name: prefix + field.name }}
        problem={problem?.fields[prefix + field.name]}
      />
    </Box>
  );

  return (
    <Stack component="form" method="post" onSubmit={onSubmit} spacing={2}>
      {problem && <Alert severity="error">{problem.message}</Alert>}
      <Box sx={grid}>{fields.map((field) => render(field))}</Box>
      {rows.map(({ key, line }, index) => (
        <Paper key={key} variant="outlined" sx={{ p: 2 }}>
          <Stack
            direction="row"
            sx={{ mb: 1.5, justifyContent: 'space-between', alignItems: 'center' }}
          >
            <Typography component="h2" variant="subtitle2">
              Baris {index + 1}
            </Typography>
            {fixedLines !== true && rows.length > 1 && (
              <Button
                size="small"
                aria-label={`Hapus baris ${index + 1}`}
                onClick={() => setRows(rows.filter((row) => row.key !== key))}
              >
                Hapus
              </Button>
            )}
          </Stack>
          <Box sx={grid}>{lineFields(line).map((field) => render(field, `lines.${index}.`))}</Box>
        </Paper>
      ))}
      <Stack direction="row" spacing={1} useFlexGap sx={{ justifyContent: 'flex-end' }}>
        {!fixedLines && (
          <Button
            sx={{ mr: 'auto' }}
            onClick={() =>
              setRows([
                ...rows,
                { key: Math.max(...rows.map((row) => row.key)) + 1, line: undefined },
              ])
            }
          >
            Tambah baris
          </Button>
        )}
        <Button href={cancelPath}>Batal</Button>
        <Button type="submit" variant="contained" loading={pending}>
          Simpan
        </Button>
      </Stack>
    </Stack>
  );
}
