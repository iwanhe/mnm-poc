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

/** Kelompok baris. Nama isiannya di API menjadi `name.0.field`. */
export interface LineSection<L> {
  name: string;
  /** Judul kelompok, dan sebutan satu barisnya, misalnya "Material". */
  title?: string;
  noun?: string;
  /** Isian satu baris. Tanpa argumen berarti baris baru. */
  lineFields: (line?: L) => FormField[];
  /** Baris yang sudah tersimpan, saat mengubah dokumen. */
  lines?: L[] | undefined;
  /** Baris berasal dari dokumen lain, jadi tidak bisa ditambah. `removable`: masih bisa dihapus. */
  fixedLines?: boolean | 'removable' | undefined;
  /** Boleh kosong, dan mulai tanpa baris. */
  optional?: boolean;
}

/** Menyatukan kelompok dengan jenis baris berbeda di satu form. */
export const lineSection = <L,>(section: LineSection<L>) =>
  section as unknown as LineSection<unknown>;

interface Props<L> extends Pick<LineSection<L>, 'lines' | 'fixedLines'> {
  fields: FormField[];
  /** Untuk dokumen dengan satu kelompok baris bernama `lines`. */
  lineFields?: LineSection<L>['lineFields'];
  /** Untuk dokumen dengan beberapa kelompok baris. */
  sections?: LineSection<unknown>[];
  save: (
    values: FormValues,
    lines: FormValues[],
    sections: Record<string, FormValues[]>,
  ) => Promise<Outcome<unknown>>;
  /** Alamat setelah tersimpan, dari jawaban API. */
  nextPath: (data: unknown) => string;
  cancelPath: string;
  saveLabel?: string;
}

interface Row {
  key: number;
  line: unknown;
}

const grid = {
  display: 'grid',
  gap: 2,
  gridTemplateColumns: { sm: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' },
};

/** Form satu halaman untuk dokumen yang punya baris. */
export function DocumentForm<L>(props: Props<L>) {
  const { fields, lineFields, lines, fixedLines, save, nextPath, cancelPath } = props;
  const sections = props.sections ?? [
    lineSection({ name: 'lines', lineFields: lineFields ?? (() => []), lines, fixedLines }),
  ];
  const router = useRouter();
  const [rows, setRows] = useState<Record<string, Row[]>>(() =>
    Object.fromEntries(
      sections.map(({ name, lines, optional }) => [
        name,
        (lines ?? (optional ? [] : [undefined])).map((line, key) => ({ key, line })),
      ]),
    ),
  );
  const [problem, setProblem] = useState<{ message: string; fields: Record<string, string> }>();
  const [pending, setPending] = useState(false);
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setProblem(undefined);
    setPending(true);
    const outcome = await attempt(() => {
      const values = Object.fromEntries(
        sections.map(({ name }) => [
          name,
          rows[name]!.map((_, index) => readForm(form, idempotencyKey, `${name}.${index}.`)),
        ]),
      );
      return save(readForm(form, idempotencyKey), values.lines ?? [], values);
    });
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

  const addButton = ({ name, noun = 'baris', fixedLines: fixed }: LineSection<unknown>) =>
    !fixed && (
      <Button
        sx={{ mr: 'auto' }}
        onClick={() =>
          setRows({
            ...rows,
            [name]: [
              ...rows[name]!,
              { key: Math.max(-1, ...rows[name]!.map((row) => row.key)) + 1, line: undefined },
            ],
          })
        }
      >
        Tambah {noun.toLowerCase()}
      </Button>
    );

  const renderLines = (section: LineSection<unknown>) => {
    const { name, noun = 'Baris', optional = false, fixedLines: fixed } = section;
    return rows[name]!.map(({ key, line }, index) => (
      <Paper key={key} variant="outlined" sx={{ p: 2 }}>
        <Stack
          direction="row"
          sx={{ mb: 1.5, justifyContent: 'space-between', alignItems: 'center' }}
        >
          <Typography component={section.title ? 'h3' : 'h2'} variant="subtitle2">
            {noun} {index + 1}
          </Typography>
          {fixed !== true && (optional || rows[name]!.length > 1) && (
            <Button
              size="small"
              aria-label={`Hapus ${noun.toLowerCase()} ${index + 1}`}
              onClick={() =>
                setRows({ ...rows, [name]: rows[name]!.filter((row) => row.key !== key) })
              }
            >
              Hapus
            </Button>
          )}
        </Stack>
        <Box sx={grid}>
          {section.lineFields(line).map((field) => render(field, `${name}.${index}.`))}
        </Box>
      </Paper>
    ));
  };

  const [only, second] = sections;
  const titled = Boolean(second ?? only?.title);
  return (
    <Stack component="form" method="post" onSubmit={onSubmit} spacing={2}>
      {problem && <Alert severity="error">{problem.message}</Alert>}
      <Box sx={grid}>{fields.map((field) => render(field))}</Box>
      {titled
        ? sections.map((section) => (
            <Stack
              key={section.name}
              component="section"
              spacing={2}
              sx={{ alignItems: 'stretch' }}
            >
              <Typography component="h2" variant="h6">
                {section.title}
              </Typography>
              {renderLines(section)}
              <div>{addButton(section)}</div>
            </Stack>
          ))
        : only && renderLines(only)}
      <Stack direction="row" spacing={1} useFlexGap sx={{ justifyContent: 'flex-end' }}>
        {!titled && only && addButton(only)}
        <Button href={cancelPath}>Batal</Button>
        <Button type="submit" variant="contained" loading={pending}>
          {props.saveLabel ?? 'Simpan'}
        </Button>
      </Stack>
    </Stack>
  );
}
