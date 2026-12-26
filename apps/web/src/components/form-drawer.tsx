'use client';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Drawer from '@mui/material/Drawer';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { type FormEvent, useId, useState } from 'react';
import type { Outcome } from '@/lib/api-problem';
import { ItemPicker } from './item-picker';
import type { Option } from './list-filter';

interface BaseField {
  /** Sama dengan nama isian di API, supaya pesan validasinya tampil di tempat yang benar. */
  name: string;
  label: string;
  helperText?: string;
}

export type FormField =
  | (BaseField & {
      type: 'text';
      value: string;
      maxLength: number;
      required?: boolean;
      multiline?: boolean;
      /** Pola isian; huruf kecil diubah menjadi huruf besar. */
      code?: boolean;
      /** Menampilkan keyboard angka di HP. */
      inputMode?: 'numeric' | 'decimal' | 'tel';
    })
  | (BaseField & { type: 'select'; value: string; options: Option[]; required?: boolean })
  | (BaseField & { type: 'switch'; value: boolean })
  | (BaseField & { type: 'date'; value: string; required?: boolean; min?: string; max?: string })
  /** Mencari item aktif di server; nilainya id item, atau kosong. */
  | (BaseField & { type: 'item'; stockable?: boolean })
  /** Hanya ditampilkan, tidak dikirim. */
  | (BaseField & { type: 'fixed'; value: string });

export interface FormValues {
  text: (name: string) => string;
  /** Null bila kosong. */
  optional: (name: string) => string | null;
  checked: (name: string) => boolean;
  /** Sama selama form ini terbuka, supaya kirim ulang tidak membuat data ganda. */
  idempotencyKey: string;
}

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
    const text = (name: string) => String(form.get(name) ?? '').trim();
    setProblem(undefined);
    setPending(true);
    const outcome = await save({
      text,
      optional: (name) => text(name) || null,
      checked: (name) => form.has(name),
      idempotencyKey,
    });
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

function Field({ field, problem }: { field: FormField; problem: string | undefined }) {
  const { name, label } = field;
  const helperText = problem ? `Isian ${problem}` : field.helperText;
  const error = problem !== undefined;

  switch (field.type) {
    case 'fixed':
      return (
        <TextField
          label={label}
          value={field.value}
          helperText={helperText}
          slotProps={{ input: { readOnly: true } }}
          variant="filled"
        />
      );
    case 'item':
      return (
        <ItemPicker
          name={name}
          label={label}
          helperText={helperText}
          error={error}
          stockable={field.stockable}
        />
      );
    case 'date':
      return (
        <TextField
          type="date"
          name={name}
          label={label}
          defaultValue={field.value}
          required={field.required ?? false}
          error={error}
          helperText={helperText}
          slotProps={{
            inputLabel: { shrink: true },
            htmlInput: { min: field.min, max: field.max },
          }}
        />
      );
    case 'switch':
      return (
        <div>
          <FormControlLabel
            label={label}
            control={<Switch name={name} defaultChecked={field.value} />}
          />
          {helperText && (
            <Typography variant="body2" color={error ? 'error' : 'textSecondary'}>
              {helperText}
            </Typography>
          )}
        </div>
      );
    case 'select':
      return (
        <TextField
          select
          name={name}
          label={label}
          defaultValue={field.value}
          required={field.required ?? false}
          error={error}
          helperText={helperText}
          slotProps={{
            select: { displayEmpty: !field.required },
            inputLabel: field.required ? {} : { shrink: true },
          }}
        >
          {field.options.map((option) => (
            <MenuItem key={option.value} value={option.value}>
              {option.label}
            </MenuItem>
          ))}
        </TextField>
      );
    case 'text':
      return (
        <TextField
          name={name}
          label={label}
          defaultValue={field.value}
          required={field.required ?? false}
          error={error}
          helperText={helperText}
          multiline={field.multiline ?? false}
          {...(field.multiline && { minRows: 2 })}
          slotProps={{
            htmlInput: {
              maxLength: field.maxLength,
              inputMode: field.inputMode,
              ...(field.code && {
                pattern: '[A-Za-z0-9_\\-]+',
                title: 'Huruf, angka, - dan _ tanpa spasi',
                autoCapitalize: 'characters',
                spellCheck: false,
                style: { textTransform: 'uppercase' },
              }),
            },
          }}
        />
      );
  }
}
