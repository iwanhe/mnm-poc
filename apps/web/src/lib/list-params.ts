export type RawParams = Record<string, string | string[] | undefined>;

const SORTS = ['code', '-code', 'name', '-name'] as const;
export type Sort = (typeof SORTS)[number];
export type Status = '' | 'aktif' | 'nonaktif';

export interface ListParams {
  search: string;
  status: Status;
  sort: Sort;
  page: number;
  /** Alamat halaman ini dengan sebagian parameter diganti. */
  linkTo: (path: string, changes: Record<string, string>) => string;
}

export const first = (value: string | string[] | undefined): string =>
  (Array.isArray(value) ? value[0] : value) ?? '';

/** Membaca parameter daftar dari URL. Isi yang tidak dikenal diganti nilai bawaan. */
export function listParams(raw: RawParams): ListParams {
  const status = first(raw.status);
  const sort = first(raw.urut) as Sort;
  return {
    search: first(raw.cari).trim().slice(0, 100),
    status: status === 'aktif' || status === 'nonaktif' ? status : '',
    sort: SORTS.includes(sort) ? sort : 'code',
    page: Math.min(Math.max(Math.trunc(Number(first(raw.halaman))) || 1, 1), 10_000),
    linkTo(path, changes) {
      const merged = { ...raw, ...changes };
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(merged)) {
        if (first(value)) params.set(key, first(value));
      }
      const query = params.toString();
      return query ? `${path}?${query}` : path;
    },
  };
}

/** Semua nilai parameter yang boleh diisi lebih dari sekali. */
export const all = (value: string | string[] | undefined): string[] => [value ?? []].flat();

/** Tanggal `YYYY-MM-DD` yang sah, selain itu diabaikan. */
export function dateParam(value: string | string[] | undefined): string | undefined {
  const text = first(value);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(text) : undefined;
  return date && !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text)
    ? text
    : undefined;
}

/** Parameter yang sama untuk semua daftar master di API. */
export const masterQuery = ({ search, status, sort, page }: ListParams, pageSize: number) => ({
  search,
  sort,
  page,
  pageSize,
  ...(status && { active: status === 'aktif' }),
});

/** Nilai parameter bila termasuk salah satu pilihan yang dikenal. */
export function oneOf<K extends string>(
  options: Record<K, unknown>,
  value: string | string[] | undefined,
): K | undefined {
  return Object.hasOwn(options, first(value)) ? (first(value) as K) : undefined;
}
