'use client';

import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import type { Option } from '@/components/list-filter';
import { optionsOf } from '@/features/master-data/types';
import { SALES_TYPES } from './types';

/** Harga price list tergantung tipe penjualan dan customer, jadi keduanya dipilih lebih dulu. */
export function PriceListSource({ customers }: { customers: Option[] }) {
  const select = (name: string, label: string, options: Option[]) => (
    <TextField select required name={name} label={label} defaultValue="">
      {options.map(({ value, label: text }) => (
        <MenuItem key={value} value={value}>
          {text}
        </MenuItem>
      ))}
    </TextField>
  );
  return (
    <Stack component="form" method="get" spacing={2} sx={{ maxWidth: 420 }}>
      {select('tipe', 'Tipe penjualan', optionsOf(SALES_TYPES))}
      {select('customer', 'Customer', customers)}
      <Button type="submit" variant="contained" sx={{ alignSelf: 'flex-start' }}>
        Lanjut
      </Button>
    </Stack>
  );
}
