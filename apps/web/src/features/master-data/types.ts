import type { components } from '@mbms/api-client';

type Schemas = components['schemas'];

export type BusinessUnit = Schemas['BusinessUnitMasterDto'];
export type Department = Schemas['DepartmentDto'];
export type Warehouse = Schemas['WarehouseDto'];
export type Location = Schemas['LocationDto'];
export type LocationType = Schemas['LocationType'];
export type Reference = Schemas['ReferenceDto'];

export const optionOf = ({ id, code, name }: Reference) => ({
  value: id,
  label: `${code} - ${name}`,
});

export const LOCATION_TYPES: Record<LocationType, string> = {
  RM: 'Bahan baku',
  FG: 'Barang jadi',
  FG_INSPECTION: 'Barang jadi, inspeksi',
  WIP_STAGING: 'Staging produksi',
  WASTE: 'Waste',
  AVAL: 'Aval',
  RETUR: 'Retur',
  HOLD: 'Ditahan',
  SPAREPART: 'Sparepart',
  SPAREPART_2ND: 'Sparepart bekas',
  BBM: 'BBM',
  TRIAL_RND: 'Trial RND',
  IN_TRANSIT: 'Dalam perjalanan',
  DEPT_LOAN: 'Dipinjam departemen',
  GENERAL: 'Umum',
};

export const LOCATION_TYPE_OPTIONS = Object.entries(LOCATION_TYPES).map(([value, label]) => ({
  value,
  label,
}));
