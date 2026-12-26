import type { components } from '@mbms/api-client';

type Schemas = components['schemas'];

export type Requisition = Schemas['RequisitionDetailDto'];
export type OpenLine = Schemas['OpenLineDto'];
export type Rfq = Schemas['RfqDetailDto'];
export type Quotation = Schemas['QuotationDto'];
export type Order = Schemas['OrderDetailDto'];
export type Receipt = Schemas['ReceiptDetailDto'];

export const REQUISITION_STATUSES: Record<Schemas['RequisitionStatus'], string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Menunggu approval',
  REJECTED: 'Ditolak',
  APPROVED: 'Disetujui',
  ORDERED: 'Sudah dipesan',
  CLOSED: 'Ditutup',
};

export const RFQ_STATUSES: Record<Schemas['RfqStatus'], string> = {
  OPEN: 'Menunggu penawaran',
  AWARDED: 'Vendor terpilih',
  CANCELLED: 'Dibatalkan',
};

export const ORDER_STATUSES: Record<Schemas['OrderStatus'], string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Menunggu approval',
  REJECTED: 'Ditolak',
  APPROVED: 'Disetujui',
  RECEIVED: 'Sudah diterima',
  CLOSED: 'Ditutup',
  CANCELLED: 'Dibatalkan',
};
