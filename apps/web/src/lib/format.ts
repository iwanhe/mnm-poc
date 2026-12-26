const dateTime = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
});
const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' });
const month = new Intl.DateTimeFormat('id-ID', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const rupiah = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  minimumFractionDigits: 2,
  trailingZeroDisplay: 'stripIfInteger',
});
const isoDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' });

/** Waktu dari API, ditampilkan dalam WIB. */
export const formatDateTime = (value: string) => `${dateTime.format(new Date(value))} WIB`;

/** Tanggal tanpa jam berbentuk YYYY-MM-DD. */
export const formatDate = (value: string) => date.format(new Date(value));

/** Bulan dari tanggal pertamanya, misalnya "Januari 2026". */
export const formatMonth = (value: string) => month.format(new Date(value));

/** Nilai dikirim API sebagai teks desimal supaya tidak dibulatkan. */
export const formatRupiah = (value: string) => rupiah.format(value as `${number}`);

/** Hari ini di Jakarta, berbentuk YYYY-MM-DD. */
export const today = () => isoDate.format(new Date());

const decimal = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 8 });

export const formatDecimal = (value: string) => decimal.format(value as `${number}`);

/**
 * Membaca angka yang diketik user: koma untuk desimal, titik hanya sebagai pemisah ribuan.
 * Null bila tidak jelas, misalnya "0.5", supaya "1.000" tidak pernah terbaca sebagai satu.
 */
export function parseDecimal(text: string): string | null {
  const value = text.trim();
  if (!/^(\d+|\d{1,3}(\.\d{3})+)(,\d+)?$/.test(value)) return null;
  return value.replaceAll('.', '').replace(',', '.');
}

/** `a - b` untuk teks desimal dari API, tanpa pembulatan. Maksimal 8 desimal. */
export function subtractDecimal(a: string, b: string): string {
  const scaled = (value: string) => {
    const [whole = '0', fraction = ''] = value.split('.');
    return BigInt(whole + fraction.padEnd(8, '0'));
  };
  const result = scaled(a) - scaled(b);
  const digits = String(result < 0n ? -result : result).padStart(9, '0');
  const fraction = digits.slice(-8).replace(/0+$/, '');
  return `${result < 0n ? '-' : ''}${digits.slice(0, -8)}${fraction && `.${fraction}`}`;
}
