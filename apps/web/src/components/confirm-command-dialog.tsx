'use client';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import TextField from '@mui/material/TextField';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import type { Outcome } from '@/lib/api-problem';

interface Props<T> {
  title: string;
  explanation: string;
  confirmLabel: string;
  color?: 'primary' | 'error';
  /** Isian bebas, misalnya alasan penolakan. */
  note?: { label: string; required: boolean };
  send: (note: string) => Promise<Outcome<T>>;
  onDone?: (data: T | undefined) => void;
  onClose: () => void;
}

/** Konfirmasi sebelum menjalankan satu command. Data halaman dimuat ulang saat ditutup. */
export function ConfirmCommandDialog<T>(props: Props<T>) {
  const {
    title,
    explanation,
    confirmLabel,
    color = 'primary',
    note,
    send,
    onDone,
    onClose,
  } = props;
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  /** Juga dipakai saat batal, supaya penolakan karena data usang langsung teratasi. */
  function finish() {
    onClose();
    router.refresh();
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = String(new FormData(event.currentTarget).get('note') ?? '').trim();
    if (note?.required && !text) return setError(`${note.label} wajib diisi.`);
    setError(undefined);
    setPending(true);
    const outcome = await send(text);
    setPending(false);
    if (!outcome.ok) return setError(outcome.problem);
    onDone?.(outcome.data);
    finish();
  }

  return (
    <Dialog open onClose={pending ? undefined : finish} fullWidth maxWidth="xs">
      <form method="post" onSubmit={onSubmit} noValidate>
        <DialogTitle sx={{ overflowWrap: 'anywhere' }}>{title}</DialogTitle>
        <DialogContent>
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}
          <DialogContentText>{explanation}</DialogContentText>
          {note && (
            <TextField
              name="note"
              label={note.label}
              required={note.required}
              multiline
              minRows={2}
              fullWidth
              sx={{ mt: 2 }}
              slotProps={{ htmlInput: { maxLength: 500 } }}
            />
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={finish} disabled={pending}>
            Batal
          </Button>
          <Button type="submit" variant="contained" color={color} loading={pending}>
            {confirmLabel}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
