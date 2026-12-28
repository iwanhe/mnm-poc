import type { components } from '@mbms/api-client';

const OFFLINE = 'Server tidak bisa dihubungi. Periksa koneksi, lalu coba lagi.';
const TOO_LARGE = 'Berkasnya terlalu besar untuk dikirim.';
const UNEXPECTED = 'Terjadi kesalahan di server. Coba lagi beberapa saat.';

type ApiError = components['schemas']['ErrorDto'];

interface ApiResult<T> {
  response: Response;
  data?: T;
  error?: unknown;
}

export type Outcome<T> =
  | { ok: true; data: T | undefined }
  | {
      ok: false;
      problem: string;
      /** Masalah per isian, dari validasi API. */
      fields?: Record<string, string>;
    };

/** Mengubah hasil panggilan API menjadi data, atau pesan yang bisa dibaca user. */
export async function outcomeOf<T>(sending: Promise<ApiResult<T>>): Promise<Outcome<T>> {
  try {
    const { response, data, error } = await sending;
    if (response.ok) return { ok: true, data };
    return {
      ok: false,
      problem: problemOf(response.status, error),
      fields: fieldProblemsOf(error),
    };
  } catch {
    return { ok: false, problem: OFFLINE };
  }
}

function problemOf(status: number, error: unknown): string {
  // Jawaban dari proxy, bukan dari API, tidak berbentuk ApiError.
  const { message = status === 413 ? TOO_LARGE : UNEXPECTED, correlationId } = (
    error && typeof error === 'object' ? error : {}
  ) as Partial<ApiError>;
  // Kode ini dicari tim IT di log API.
  return status >= 500 && correlationId ? `${message} Kode laporan: ${correlationId}` : message;
}

function fieldProblemsOf(error: unknown): Record<string, string> {
  const { details } = (error && typeof error === 'object' ? error : {}) as Partial<ApiError>;
  const fields = (details as { fields?: unknown } | undefined)?.fields;
  if (!Array.isArray(fields)) return {};
  return Object.fromEntries(
    (fields as { field: string; problem: string }[]).map(({ field, problem }) => [field, problem]),
  );
}
