/**
 * Tipe penjualan FPM OTS. Kodenya menjadi bagian nomor dokumen, dan menentukan BU penjualnya.
 * - `goods`: barang hasil produksi.
 * - `service`: jasa atas material milik customer.
 * - `scrap`: aval hasil lelang, tanpa quotation.
 */
const TYPES = {
  '101': { name: 'Penjualan Percetakan', unit: 'PRT', kind: 'goods' },
  '102': { name: 'Penjualan Lem', unit: 'LEM', kind: 'goods' },
  '103': { name: 'Penjualan Engineering', unit: 'ENG', kind: 'goods' },
  '104': { name: 'Penjualan Aval Percetakan', unit: 'PRT', kind: 'scrap' },
  '105': { name: 'Penjualan Aval Engineering', unit: 'ENG', kind: 'scrap' },
  '201': { name: 'Jasa Percetakan', unit: 'PRT', kind: 'service' },
  '202': { name: 'Jasa Engineering', unit: 'ENG', kind: 'service' },
  '203': { name: 'Jasa Potong Pita Cukai', unit: 'PRT', kind: 'service' },
} as const satisfies Record<
  string,
  { name: string; unit: string; kind: 'goods' | 'service' | 'scrap' }
>;

export type SalesType = keyof typeof TYPES;
export const SALES_TYPES = Object.keys(TYPES) as SalesType[];
export const salesTypeOf = (code: SalesType) => TYPES[code];

/** Aval dijual lewat lelang, jadi tidak pernah ditawarkan. */
export const QUOTED_TYPES = SALES_TYPES.filter((code) => TYPES[code].kind !== 'scrap');
