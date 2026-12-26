const dateTime = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
});
const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' });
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

/** Nilai dikirim API sebagai teks desimal supaya tidak dibulatkan. */
export const formatRupiah = (value: string) => rupiah.format(value as `${number}`);

/** Hari ini di Jakarta, berbentuk YYYY-MM-DD. */
export const today = () => isoDate.format(new Date());
