'use client';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Drawer from '@mui/material/Drawer';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { type FormEvent, useId, useState } from 'react';
import type { Outcome } from '@/lib/api-problem';
import { attempt, type FormValues, readForm } from '@/lib/form-values';
import { Field, type FormField } from './form-field';

export type { FormField, FormValues };

interface Props {
  title: string;
  /** Penjelasan singkat di atas isian. */
  note?: string;
  fields: FormField[];
  save: (values: FormValues) => Promise<Outcome<unknown>>;
  onClose: () => void;
}

/** Form tambah dan ubah yang terbuka di sisi kanan. Data halaman dimuat ulang saat ditutup. */
export function FormDrawer({ title, note, fields, save, onClose }: Props) {
  const router = useRouter();
  const titleId = useId();
  const [problem, setProblem] = useState<{ message: string; fields: Record<string, string> }>();
  const [pending, setPending] = useState(false);
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  /** Juga dipakai saat batal, supaya penolakan karena data usang langsung teratasi. */
  function finish() {
    onClose();
    router.refresh();
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setProblem(undefined);
    setPending(true);
    const outcome = await attempt(() => save(readForm(form, idempotencyKey)));
    setPending(false);
    if (outcome.ok) return finish();
    setProblem({ message: outcome.problem, fields: outcome.fields ?? {} });
  }

  return (
    <Drawer
      anchor="right"
      open
      onClose={pending ? undefined : finish}
      sx={{ zIndex: 'modal' }}
      slotProps={{
        paper: {
          role: 'dialog',
          'aria-modal': true,
          'aria-labelledby': titleId,
          sx: { width: { xs: '100%', sm: 420 } },
        },
      }}
    >
      <Stack component="form" method="post" onSubmit={onSubmit} spacing={2} sx={{ p: 3 }}>
        <Typography id={titleId} component="h2" variant="h6">
          {title}
        </Typography>
        {note && <Typography variant="body2">{note}</Typography>}
        {problem && <Alert severity="error">{problem.message}</Alert>}
        {fields.map((field) => (
          <Field key={field.name} field={field} problem={problem?.fields[field.name]} />
        ))}
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
          <Button onClick={finish} disabled={pending}>
            Batal
          </Button>
          <Button type="submit" variant="contained" loading={pending}>
            Simpan
          </Button>
        </Stack>
      </Stack>
    </Drawer>
  );
}
