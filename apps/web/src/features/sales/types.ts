import type { components } from '@mbms/api-client';

type Schemas = components['schemas'];

export type Inquiry = Schemas['InquiryDetailDto'];
export type EstimateMaterial = Schemas['EstimateMaterialDto'];
export type Quotation = Schemas['SalesQuotationDetailDto'];
export type SalesType = Schemas['SalesType'];

export const SALES_TYPES: Record<SalesType, string> = {
  '101': '101 Penjualan Percetakan',
  '102': '102 Penjualan Lem',
  '103': '103 Penjualan Engineering',
  '104': '104 Penjualan Aval Percetakan',
  '105': '105 Penjualan Aval Engineering',
  '201': '201 Jasa Percetakan',
  '202': '202 Jasa Engineering',
  '203': '203 Jasa Potong Pita Cukai',
};

/** Aval dijual lewat lelang, tanpa inquiry dan quotation. */
export const QUOTED_TYPES = Object.entries(SALES_TYPES)
  .filter(([code]) => code !== '104' && code !== '105')
  .map(([value, label]) => ({ value, label }));

export type PriceAgreement = Schemas['PriceAgreementDetailDto'];
export type PriceKind = Schemas['PriceKind'];
export type SalesOrder = Schemas['SalesOrderDetailDto'];

export const PRICE_KINDS: Record<PriceKind, string> = {
  PRICE_LIST: 'Price list',
  AGREEMENT: 'Agreement',
};

export const PRICE_STATUSES: Record<Schemas['PriceStatus'], string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Menunggu approval',
  REJECTED: 'Ditolak',
  APPROVED: 'Disetujui',
  CLOSED: 'Ditutup',
};

export const SALES_ORDER_STATUSES: Record<Schemas['SalesOrderStatus'], string> = {
  DRAFT: 'Draft',
  CONFIRMED: 'Dikonfirmasi',
  CLOSED: 'Selesai',
  CANCELLED: 'Dibatalkan',
};

export const PRICE_SOURCES: Record<Schemas['PriceSource'], string> = {
  QUOTATION: 'Quotation',
  AGREEMENT: 'Agreement',
  PRICE_LIST: 'Price list',
};

export const INQUIRY_STATUSES: Record<Schemas['InquiryStatus'], string> = {
  OPEN: 'Terbuka',
  CLOSED: 'Ditutup',
};

export const QUOTATION_STATUSES: Record<Schemas['QuotationStatus'], string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Menunggu approval',
  REJECTED: 'Ditolak Direktur',
  SENT: 'Disetujui, menunggu customer',
  ACCEPTED: 'Diterima customer',
  DECLINED: 'Ditolak customer',
  CANCELLED: 'Dibatalkan',
};

export const COST_TYPES: Record<Schemas['CostType'], string> = {
  PAPER: 'Kertas',
  INK: 'Tinta',
  PLATE: 'Plat',
  OTHER: 'Material lain',
  LABOUR: 'Tenaga kerja',
  MACHINE: 'Mesin',
  SUBCON: 'Vendor',
  OVERHEAD: 'Overhead',
};

export type Delivery = Schemas['DeliveryDetailDto'];
export type CustomerReturn = Schemas['CustomerReturnDetailDto'];
export type Deliverable = Schemas['DeliverableDto'];

export const DELIVERY_STATUSES: Record<Schemas['DeliveryStatus'], string> = {
  DRAFT: 'Draft',
  SHIPPED: 'Dalam perjalanan',
  CONFIRMED: 'Diterima customer',
  CANCELLED: 'Dibatalkan',
};
