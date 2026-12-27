import type { LocationType } from './types';

/** Lokasi yang tidak menerima hasil produksi maupun waste. API juga menolaknya. */
export const NOT_RECEIVING: LocationType[] = [
  'IN_TRANSIT',
  'DEPT_LOAN',
  'SUBCON',
  'HOLD',
  'RETUR',
  'SPAREPART_2ND',
];

/** Lokasi yang tidak menerima hasil baik. */
export const NOT_FOR_OUTPUT: LocationType[] = [...NOT_RECEIVING, 'WASTE', 'AVAL'];

/** Bukan tempat menyimpan bahan siap pakai. */
export const NOT_STORAGE: LocationType[] = [...NOT_FOR_OUTPUT, 'WIP_STAGING', 'FG_INSPECTION'];
