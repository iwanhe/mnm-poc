'use client';

import Autocomplete from '@mui/material/Autocomplete';
import TextField from '@mui/material/TextField';
import { useEffect, useEffectEvent, useState } from 'react';

interface Props<T extends { id: string }> {
  name: string;
  label: string;
  helperText: string | undefined;
  error: boolean;
  initial?: T | undefined;
  optionLabel: (option: T) => string;
  /** Kata kunci saat pilihan sudah terisi, supaya daftarnya tetap memuat pilihan itu. */
  searchText: (option: T) => string;
  search: (text: string, signal: AbortSignal) => Promise<T[] | undefined>;
}

/** Memilih satu data yang dicari di API, untuk daftar yang bisa ribuan. */
export function SearchPicker<T extends { id: string }>(props: Props<T>) {
  const { name, label, helperText, error, initial, optionLabel, searchText } = props;
  const [value, setValue] = useState<T | null>(initial ?? null);
  const [text, setText] = useState(initial ? optionLabel(initial) : '');
  const [options, setOptions] = useState<T[]>([]);
  const query =
    value && text === optionLabel(value) ? searchText(value) : text.trim().slice(0, 100);

  const load = useEffectEvent(async (signal: AbortSignal) => {
    const found = await props.search(query, signal).catch(() => undefined);
    if (!signal.aborted) setOptions(found ?? []);
  });
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => void load(controller.signal), 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  return (
    <>
      <input type="hidden" name={name} value={value?.id ?? ''} />
      <Autocomplete
        options={options}
        value={value}
        onChange={(_, option) => setValue(option)}
        inputValue={text}
        onInputChange={(_, next) => setText(next)}
        getOptionLabel={optionLabel}
        getOptionKey={(option) => option.id}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        filterOptions={(all) => all}
        noOptionsText="Tidak ada yang cocok"
        renderInput={(params) => (
          <TextField {...params} label={label} helperText={helperText} error={error} />
        )}
      />
    </>
  );
}
