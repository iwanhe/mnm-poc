import type { components } from '@mbms/api-client';
import { formatDate, formatDecimal, formatMonth, formatRupiah } from '@/lib/format';

export type ReportColumnType = components['schemas']['ReportColumnType'];

const FORMATS: Record<ReportColumnType, (value: string) => string> = {
  text: (value) => value,
  number: formatDecimal,
  money: formatRupiah,
  date: formatDate,
  month: formatMonth,
  // Sudah dalam WIB dari API.
  datetime: (value) => `${formatDate(value.slice(0, 10))} ${value.slice(11).replace(':', '.')}`,
  flag: (value) => value,
};

export const formatCell = (value: string | null, type: ReportColumnType): string =>
  value === null ? '-' : FORMATS[type](value);

export const isNumeric = (type: ReportColumnType) => type === 'number' || type === 'money';
