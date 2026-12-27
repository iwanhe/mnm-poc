'use client';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { type ChangeEvent, useState } from 'react';
import type { Outcome } from '@/lib/api-problem';

const MAX_BYTES = 10 * 1024 * 1024;

/** Memilih lalu langsung mengunggah satu berkas. Isinya tetap diperiksa API. */
export function UploadButton(props: {
  label: string;
  /** Bila bukan PDF atau gambar. */
  accept?: { types: string; hint: string };
  send: (file: File) => Promise<Outcome<unknown>>;
}) {
  const { label, send } = props;
  const { types, hint } = props.accept ?? {
    types: '.pdf,.jpg,.jpeg,.png',
    hint: 'PDF, JPG, atau PNG, paling besar 10 MB.',
  };
  const router = useRouter();
  const [problem, setProblem] = useState<string>();
  const [pending, setPending] = useState(false);

  async function onChange({ target }: ChangeEvent<HTMLInputElement>) {
    const file = target.files?.[0];
    // Dikosongkan, supaya berkas yang sama bisa dipilih lagi setelah gagal.
    target.value = '';
    if (!file) return;
    if (file.size > MAX_BYTES) return setProblem('Ukuran berkas paling besar 10 MB.');
    setProblem(undefined);
    setPending(true);
    const outcome = await send(file);
    setPending(false);
    if (outcome.ok) router.refresh();
    else setProblem(outcome.problem);
  }

  return (
    <Stack spacing={1} sx={{ my: 1, alignItems: 'flex-start' }}>
      {problem && <Alert severity="error">{problem}</Alert>}
      <Button component="label" variant="outlined" loading={pending}>
        {label}
        <input type="file" hidden accept={types} onChange={onChange} />
      </Button>
      <Typography variant="body2" color="textSecondary">
        {hint}
      </Typography>
    </Stack>
  );
}
