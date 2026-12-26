'use client';

import type { components } from '@mbms/api-client';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { type BalanceFilter, BalancePicker } from './balance-picker';
import { ItemPicker, type PickedItem } from './item-picker';
import type { Option } from './list-filter';

interface BaseField {
  /** Sama dengan nama isian di API, supaya pesan validasinya tampil di tempat yang benar. */
  name: string;
  label: string;
  helperText?: string;
  /** Selebar satu baris penuh di form dokumen. */
  wide?: boolean;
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
  /** Bulan `YYYY-MM`. */
  | (BaseField & { type: 'month'; value: string })
  /** Mencari item aktif di server; nilainya id item, atau kosong. */
  | (BaseField & { type: 'item'; stockable?: boolean; value?: PickedItem })
  /** Baris saldo stok; nilainya id saldo. */
  | (BaseField & {
      type: 'balance';
      value?: components['schemas']['StockBalanceDto'];
      filter?: BalanceFilter;
    })
  /** Hanya ditampilkan, tidak dikirim. */
  | (BaseField & { type: 'fixed'; value: string })
  /** Dikirim tanpa ditampilkan, misalnya id baris asalnya. */
  | (BaseField & { type: 'hidden'; value: string });

interface Props {
  field: FormField;
  problem: string | undefined;
}

/** Satu isian form, dengan pesan validasi dari API di bawahnya. */
export function Field({ field, problem }: Props) {
  const { name, label } = field;
  const helperText = problem ? `Isian ${problem}` : field.helperText;
  const error = problem !== undefined;

  switch (field.type) {
    case 'hidden':
      return <input type="hidden" name={name} value={field.value} />;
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
          initial={field.value}
        />
      );
    case 'balance':
      return (
        <BalancePicker
          name={name}
          label={label}
          helperText={helperText}
          error={error}
          initial={field.value}
          filter={field.filter}
        />
      );
    case 'month':
      return (
        <TextField
          type="month"
          name={name}
          label={label}
          defaultValue={field.value}
          required
          error={error}
          helperText={helperText}
          slotProps={{ inputLabel: { shrink: true }, htmlInput: { placeholder: 'YYYY-MM' } }}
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
