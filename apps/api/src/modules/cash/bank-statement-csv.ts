import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';

export interface StatementRow {
  /** `YYYY-MM-DD` */
  txnDate: string;
  description: string;
  reference: string | null;
  /** Positif uang masuk, negatif uang keluar. */
  amount: string;
  balance: string | null;
  /** Sama untuk baris yang sama, juga di berkas lain. */
  rowKey: string;
}

const MAX_ROWS = 10_000;

/** Nama kolom yang dikenali, tanpa membedakan huruf besar. */
const COLUMNS = {
  date: ['tanggal', 'tgl', 'date'],
  description: ['keterangan', 'uraian', 'description'],
  reference: ['referensi', 'ref', 'reference'],
  incoming: ['masuk', 'kredit', 'credit'],
  outgoing: ['keluar', 'debit', 'debet'],
  balance: ['saldo', 'balance'],
} as const;
type Column = keyof typeof COLUMNS;

/**
 * Membaca mutasi bank. Kredit di rekening koran berarti uang masuk. Pemisah kolomnya koma, titik
 * koma, atau tab; angkanya boleh bergaya Indonesia atau Inggris.
 */
export function readStatement(buffer: Buffer | undefined): StatementRow[] {
  if (!buffer || buffer.length === 0) throw invalid('FILE_REQUIRED', 'Pilih berkasnya dulu');
  if (buffer.includes(0)) throw invalid('FILE_TYPE', 'Berkas harus CSV. Simpan Excel sebagai CSV.');
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const [header, ...rows] = parseCsv(text, separatorOf(text));
  const names = (header ?? []).map((name) => name.trim().toLowerCase());
  const at = Object.fromEntries(
    Object.entries(COLUMNS).map(([column, known]) => [
      column,
      names.findIndex((name) => (known as readonly string[]).includes(name)),
    ]),
  ) as Record<Column, number>;
  if (at.date < 0 || at.description < 0 || at.incoming < 0 || at.outgoing < 0) {
    throw invalid(
      'COLUMNS_MISSING',
      'Baris pertama harus berisi nama kolom: tanggal, keterangan, masuk, dan keluar. Kolom referensi dan saldo boleh ada.',
    );
  }
  if (rows.length > MAX_ROWS) {
    throw invalid('TOO_MANY_ROWS', `Paling banyak ${MAX_ROWS} baris per berkas`);
  }
  const seen = new Map<string, number>();
  const result = rows.flatMap((cells, index): StatementRow[] => {
    const cell = (column: Column) => (at[column] < 0 ? '' : (cells[at[column]] ?? '').trim());
    if (cells.every((value) => value.trim() === '')) return [];
    const problem = (message: string) => invalid('ROW_INVALID', `Baris ${index + 2}: ${message}`);
    const txnDate = dateOf(cell('date'));
    if (!txnDate) throw problem('tanggal harus berbentuk 31/12/2026 atau 2026-12-31');
    const [incoming, outgoing] = [amountOf(cell('incoming')), amountOf(cell('outgoing'))];
    if (incoming === undefined || outgoing === undefined) throw problem('angkanya tidak terbaca');
    const [isIn, isOut] = [Number(incoming) !== 0, Number(outgoing) !== 0];
    if (isIn === isOut) throw problem('isi salah satu, uang masuk atau uang keluar');
    const balance = cell('balance') === '' ? null : amountOf(cell('balance'));
    if (balance === undefined) throw problem('saldonya tidak terbaca');
    const amount = isIn ? incoming : negated(outgoing);
    const description = cell('description').replace(/\s+/g, ' ').slice(0, 500);
    const reference = cell('reference').slice(0, 100) || null;
    const content = JSON.stringify([txnDate, description, reference, amount, balance]);
    // Dua transaksi yang persis sama di satu berkas tetap dua baris.
    const nth = (seen.get(content) ?? 0) + 1;
    seen.set(content, nth);
    const rowKey = createHash('sha256').update(`${content}#${nth}`).digest('hex');
    return [{ txnDate, description, reference, amount, balance, rowKey }];
  });
  if (result.length === 0) throw invalid('FILE_EMPTY', 'Berkas ini tidak berisi mutasi');
  // Sebagian bank menulis yang terbaru di atas. Saldo terakhir dibaca dari baris terakhir.
  return result[0]!.txnDate > result.at(-1)!.txnDate ? result.reverse() : result;
}

/** Pemisah yang paling banyak muncul di baris pertama. */
function separatorOf(text: string): string {
  const [header = ''] = text.split('\n', 1);
  const count = (separator: string) => header.split(separator).length;
  return [';', ',', '\t'].reduce((best, next) => (count(next) > count(best) ? next : best));
}

function parseCsv(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[index + 1] === '"') {
        cell += '"';
        index++;
      } else quoted = false;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === separator) {
      row.push(cell);
      cell = '';
    } else if (char === '\n') {
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else if (char !== '\r') cell += char;
  }
  if (cell !== '' || row.length > 0) rows.push([...row, cell]);
  return rows;
}

function dateOf(text: string): string | undefined {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const local = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  const parts = iso ? [iso[1], iso[2], iso[3]] : local ? [local[3], local[2], local[1]] : undefined;
  if (!parts) return undefined;
  const date = parts.map((part) => part!.padStart(2, '0')).join('-');
  const parsed = new Date(date);
  // 31 Februari tidak ada, walau bentuknya benar.
  const real = !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
  return real ? date : undefined;
}

/** Kosong berarti nol. `1.234.567,89`, `1,234,567.89`, dan `1234567.89` sama-sama terbaca. */
function amountOf(text: string): string | undefined {
  const plain = text.replace(/^Rp\s*/i, '').replace(/\s/g, '');
  if (plain === '' || plain === '-') return '0.00';
  const match = /^(-?)(\d{1,3}(?:([.,])\d{3})*|\d+)(?:([.,])(\d{1,2}))?$/.exec(plain);
  if (!match) return undefined;
  const [, sign = '', whole = '', group, point, cents = ''] = match;
  if (group && group === point) return undefined;
  const digits = whole.replace(/[.,]/g, '').replace(/^0+(?=\d)/, '');
  if (digits.length > 15) return undefined;
  const value = `${digits}.${cents.padEnd(2, '0')}`;
  return sign && Number(value) !== 0 ? `-${value}` : value;
}

const negated = (amount: string) => (amount.startsWith('-') ? amount.slice(1) : `-${amount}`);

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
