import type { components } from '@mbms/api-client';

type Schemas = components['schemas'];

export type BusinessUnit = Schemas['BusinessUnitMasterDto'];
export type Department = Schemas['DepartmentDto'];
export type Warehouse = Schemas['WarehouseDto'];
export type Location = Schemas['LocationDto'];
export type LocationType = Schemas['LocationType'];
export type Reference = Schemas['ReferenceDto'];
export type Customer = Schemas['CustomerDto'];
export type Item = Schemas['ItemDto'];
export type Uom = Schemas['MasterDto'];
export type UomConversion = Schemas['UomConversionDto'];
export type ItemType = Schemas['ItemTypeDto'];
export type ItemCategory = Schemas['ItemCategoryDto'];
export type MaterialGroup = Schemas['MaterialGroup'];
export type WorkCenter = Schemas['WorkCenterDto'];
export type LotStatus = Schemas['LotStatus'];
export type ReasonCode = Schemas['ReasonCodeDto'];
export type ReasonDirection = Schemas['ReasonDirection'];
export type Vendor = Schemas['VendorDto'];
export type VendorType = Schemas['VendorType'];
export type Currency = Schemas['MasterDto'];
export type PaymentTerm = Schemas['PaymentTermDto'];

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
  SUBCON: 'Di vendor (subkon)',
  GENERAL: 'Umum',
};

export const LOT_STATUSES: Record<LotStatus, string> = {
  PASS: 'Langsung boleh dipakai',
  QUARANTINE: 'Karantina, menunggu QC',
};

export const MATERIAL_GROUPS: Record<MaterialGroup, string> = {
  PAPER: 'Kertas',
  INK: 'Tinta',
  PLATE: 'Plat',
  OTHER: 'Material lain',
};

export const REASON_DIRECTIONS: Record<ReasonDirection, string> = {
  IN: 'Masuk',
  OUT: 'Keluar',
  BOTH: 'Masuk dan keluar',
};

export const VENDOR_TYPES: Record<VendorType, string> = {
  GOODS: 'Barang',
  SUBCON: 'Subkontraktor',
  SERVICE: 'Jasa',
};

/** Mengubah daftar label menjadi pilihan di form dan filter. */
export const optionsOf = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));
