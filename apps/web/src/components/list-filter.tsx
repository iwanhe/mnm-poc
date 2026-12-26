'use client';

import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';

export interface Option {
  value: string;
  label: string;
}

export interface FilterSelect {
  name: string;
  label: string;
  value: string;
  options: Option[];
}

interface Props {
  searchLabel: string;
  search: string;
  selects?: FilterSelect[];
  /** Urutan yang dipertahankan saat menyaring. */
  sort?: string;
}

/** Mengirim filter sebagai parameter URL, jadi hasilnya bisa dibagikan dan di-refresh. */
export function ListFilter({ searchLabel, search, selects = [], sort }: Props) {
  return (
    <Stack
      // Isian mengikuti URL, termasuk setelah tombol kembali di browser.
      key={JSON.stringify([search, selects.map(({ value }) => value)])}
      component="form"
      role="search"
      direction={{ xs: 'column', md: 'row' }}
      spacing={1}
      sx={{ mb: 2 }}
    >
      <TextField
        name="cari"
        label={searchLabel}
        size="small"
        defaultValue={search}
        sx={{ flexGrow: 1, maxWidth: { md: 360 } }}
        slotProps={{ htmlInput: { maxLength: 100 } }}
      />
      {selects.map(({ name, label, value, options }) => (
        <TextField
          key={name}
          select
          name={name}
          label={label}
          size="small"
          defaultValue={value}
          sx={{ minWidth: 160 }}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
        >
          <MenuItem value="">Semua</MenuItem>
          {options.map((option) => (
            <MenuItem key={option.value} value={option.value}>
              {option.label}
            </MenuItem>
          ))}
        </TextField>
      ))}
      {sort && <input type="hidden" name="urut" value={sort} />}
      <Button type="submit">Terapkan</Button>
    </Stack>
  );
}
