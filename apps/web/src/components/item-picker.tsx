'use client';

import Autocomplete from '@mui/material/Autocomplete';
import TextField from '@mui/material/TextField';
import type { components } from '@mbms/api-client';
import { useEffect, useState } from 'react';
import { browserApi } from '@/lib/browser-api';

type Item = Pick<components['schemas']['ItemDto'], 'id' | 'code' | 'name'>;

interface Props {
  name: string;
  label: string;
  helperText: string | undefined;
  error: boolean;
  /** Hanya item yang masuk stok. */
  stockable?: boolean | undefined;
}

const label = (item: Item) => `${item.code} - ${item.name}`;

/** Memilih satu item aktif. Pencarian dikerjakan API, karena itemnya bisa ribuan. */
export function ItemPicker({ name, label: fieldLabel, helperText, error, stockable }: Props) {
  const [value, setValue] = useState<Item | null>(null);
  const [text, setText] = useState('');
  const [options, setOptions] = useState<Item[]>([]);
  const search = value && text === label(value) ? value.code : text.trim().slice(0, 100);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const found = await browserApi
        .GET('/api/v1/items', {
          params: {
            query: { search, active: true, pageSize: 20, ...(stockable && { stockable }) },
          },
          signal: controller.signal,
        })
        .catch(() => undefined);
      if (!controller.signal.aborted) setOptions(found?.data?.items ?? []);
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search, stockable]);

  return (
    <>
      <input type="hidden" name={name} value={value?.id ?? ''} />
      <Autocomplete
        options={options}
        value={value}
        onChange={(_, item) => setValue(item)}
        inputValue={text}
        onInputChange={(_, next) => setText(next)}
        getOptionLabel={label}
        getOptionKey={(item) => item.id}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        filterOptions={(all) => all}
        noOptionsText="Tidak ada item yang cocok"
        renderInput={(params) => (
          <TextField {...params} label={fieldLabel} helperText={helperText} error={error} />
        )}
      />
    </>
  );
}
