'use client';

import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import type { ReactNode } from 'react';

/**
 * Pilihan baris di tabel, dikirim lewat form di sekelilingnya. Harus Client Component:
 * `FormControlLabel` membaca isi `control`, yang belum tersedia di Server Component.
 */
export function RowCheckbox(props: { name: string; value: string; children: ReactNode }) {
  const { name, value, children } = props;
  return (
    <FormControlLabel
      control={<Checkbox name={name} value={value} size="small" />}
      label={children}
    />
  );
}
