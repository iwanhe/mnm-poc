'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';

const OFFLINE = 'Server tidak bisa dihubungi. Periksa koneksi, lalu coba lagi.';
const UNEXPECTED = 'Terjadi kesalahan di server. Coba lagi beberapa saat.';

interface Result {
  response: Response;
  error?: unknown;
}

/** Mengirim form, menampilkan pesan dari API, lalu membuka halaman utama bila berhasil. */
export function useAuthForm(send: (form: FormData) => Promise<Result | string>) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    setPending(true);
    const problem = await problemOf(send(new FormData(event.currentTarget)));
    if (problem) {
      setError(problem);
      setPending(false);
      return;
    }
    router.replace('/');
    router.refresh();
  }

  return { error, pending, onSubmit };
}

async function problemOf(sending: Promise<Result | string>): Promise<string | undefined> {
  try {
    const result = await sending;
    if (typeof result === 'string') return result;
    if (result.response.ok) return undefined;
    const { message } = (result.error ?? {}) as { message?: unknown };
    return result.response.status < 500 && typeof message === 'string' ? message : UNEXPECTED;
  } catch {
    return OFFLINE;
  }
}
