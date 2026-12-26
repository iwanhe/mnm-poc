'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import type { Outcome } from '@/lib/api-problem';

/** Mengirim form, menampilkan masalahnya, atau membuka halaman utama bila berhasil. */
export function useAuthForm(send: (form: FormData) => Promise<Outcome<unknown>>) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    setPending(true);
    const outcome = await send(new FormData(event.currentTarget));
    if (!outcome.ok) {
      setError(outcome.problem);
      setPending(false);
      return;
    }
    router.replace('/');
    router.refresh();
  }

  return { error, pending, onSubmit };
}
