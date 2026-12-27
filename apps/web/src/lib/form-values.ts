import type { Outcome } from './api-problem';
import { parseDecimal } from './format';

export interface FormValues {
  text: (name: string) => string;
  /** Null bila kosong. */
  optional: (name: string) => string | null;
  checked: (name: string) => boolean;
  /** Angka yang diketik user, sebagai teks desimal untuk API. Yang tidak jelas ditandai di form. */
  decimal: (name: string) => string;
  optionalDecimal: (name: string) => string | null;
  /** Seperti `optionalDecimal`, tetapi boleh negatif, misalnya suhu. */
  optionalMeasure: (name: string) => string | null;
  /** Sama selama form ini terbuka, supaya kirim ulang tidak membuat data ganda. */
  idempotencyKey: string;
}

class FieldProblem extends Error {
  constructor(readonly field: string) {
    super('Ada angka yang belum sesuai.');
  }
}

/** `prefix` dipakai untuk baris dokumen, misalnya `lines.0.`. */
export function readForm(form: FormData, idempotencyKey: string, prefix = ''): FormValues {
  const text = (name: string) => String(form.get(prefix + name) ?? '').trim();
  const decimal = (name: string, signed = false) => {
    const typed = text(name);
    const minus = signed && typed.startsWith('-') ? '-' : '';
    const value = parseDecimal(typed.slice(minus.length));
    if (value === null) throw new FieldProblem(prefix + name);
    return minus + value;
  };
  return {
    text,
    optional: (name) => text(name) || null,
    checked: (name) => form.has(prefix + name),
    decimal: (name) => decimal(name),
    optionalDecimal: (name) => (text(name) ? decimal(name) : null),
    optionalMeasure: (name) => (text(name) ? decimal(name, true) : null),
    idempotencyKey,
  };
}

/** Menjalankan penyimpanan, dan mengubah angka yang tidak jelas menjadi pesan di isiannya. */
export async function attempt<T>(save: () => Promise<Outcome<T>>): Promise<Outcome<T>> {
  try {
    return await save();
  } catch (error) {
    if (!(error instanceof FieldProblem)) throw error;
    return {
      ok: false,
      problem: error.message,
      fields: {
        [error.field]: 'harus angka dengan koma sebagai desimal, misalnya 0,5 atau 1.000',
      },
    };
  }
}
