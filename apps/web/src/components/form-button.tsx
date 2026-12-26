'use client';

import Button from '@mui/material/Button';
import { type ComponentProps, useState } from 'react';
import { FormDrawer } from './form-drawer';

type Props = Omit<ComponentProps<typeof FormDrawer>, 'onClose'> & {
  label: string;
  /** Nama lengkap untuk pembaca layar, bila tombolnya berulang di setiap baris. */
  ariaLabel?: string;
  size?: 'small';
  variant?: 'contained' | 'outlined';
};

/** Tombol yang membuka form di sisi kanan. */
export function FormButton({ label, ariaLabel, size, variant, ...form }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        {...(size && { size })}
        {...(variant && { variant })}
        {...(ariaLabel && { 'aria-label': ariaLabel })}
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      {open && <FormDrawer {...form} onClose={() => setOpen(false)} />}
    </>
  );
}
