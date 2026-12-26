const OFFLINE = 'Server tidak bisa dihubungi. Periksa koneksi, lalu coba lagi.';
const UNEXPECTED = 'Terjadi kesalahan di server. Coba lagi beberapa saat.';
const INVALID = 'Ada isian yang belum sesuai. Periksa lagi, lalu simpan.';

interface ApiResult<T> {
  response: Response;
  data?: T;
  error?: unknown;
}

export type Outcome<T> = { ok: true; data: T | undefined } | { ok: false; problem: string };

/** Mengubah hasil panggilan API menjadi data, atau pesan yang bisa dibaca user. */
export async function outcomeOf<T>(sending: Promise<ApiResult<T>>): Promise<Outcome<T>> {
  try {
    const { response, data, error } = await sending;
    if (response.ok) return { ok: true, data };
    if (response.status >= 500) return { ok: false, problem: UNEXPECTED };
    const { message } = (error ?? {}) as { message?: unknown };
    return { ok: false, problem: typeof message === 'string' ? message : INVALID };
  } catch {
    return { ok: false, problem: OFFLINE };
  }
}
