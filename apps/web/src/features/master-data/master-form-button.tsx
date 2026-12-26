'use client';

import Button from '@mui/material/Button';
import { useState } from 'react';
import { FormDrawer, type FormField, type FormValues } from '@/components/form-drawer';
import type { Outcome } from '@/lib/api-problem';

interface Props {
  /** Nama masternya, misalnya "gudang". */
  noun: string;
  /** Kode data yang diubah. Kosong berarti menambah. */
  editing?: string | undefined;
  fields: FormField[];
  save: (values: FormValues) => Promise<Outcome<unknown>>;
}

export function MasterFormButton({ noun, editing, fields, save }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {editing ? (
        <Button size="small" aria-label={`Ubah ${editing}`} onClick={() => setOpen(true)}>
          Ubah
        </Button>
      ) : (
        <Button variant="contained" onClick={() => setOpen(true)}>
          Tambah {noun}
        </Button>
      )}
      {open && (
        <FormDrawer
          title={editing ? `Ubah ${editing}` : `Tambah ${noun}`}
          fields={fields}
          save={save}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** Kode bisa diisi saat menambah, lalu terkunci karena dipakai di nomor dokumen dan riwayat. */
export const codeField = (
  code: string | undefined,
  maxLength: number,
  helperText = '',
): FormField =>
  code
    ? { type: 'fixed', name: 'code', label: 'Kode', value: code }
    : {
        type: 'text',
        name: 'code',
        label: 'Kode',
        value: '',
        maxLength,
        required: true,
        code: true,
        helperText: `${helperText}Tidak bisa diubah setelah disimpan`,
      };

export const nameField = (name = '', maxLength = 100): FormField => ({
  type: 'text',
  name: 'name',
  label: 'Nama',
  value: name,
  maxLength,
  required: true,
});
