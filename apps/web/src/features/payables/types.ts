import type { components } from '@mbms/api-client';

type Schemas = components['schemas'];

export type VendorInvoice = Schemas['InvoiceDetailDto'];
export type UnbilledReceipt = Schemas['UnbilledReceiptDto'];
export type SaveInvoice = Schemas['SaveInvoiceDto'];

export const INVOICE_KINDS: Record<Schemas['InvoiceKind'], string> = {
  ORDER: 'Atas penerimaan PO',
  GENERAL: 'Biaya umum tanpa PO',
};

export const INVOICE_STATUSES: Record<Schemas['InvoiceStatus'], string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Menunggu keputusan',
  REJECTED: 'Ditolak',
  POSTED: 'Dibukukan',
  CANCELLED: 'Dibatalkan',
};

export type VendorPayment = Schemas['PaymentDetailDto'];
export type OpenAdvance = Schemas['OpenAdvanceDto'];
export type PayableInvoice = Schemas['PayableInvoiceDto'];

export const PAYMENT_KINDS: Record<Schemas['PaymentKind'], string> = {
  INVOICE: 'Pembayaran faktur',
  ADVANCE: 'Uang muka',
};

export const PAYMENT_STATUSES: Record<Schemas['PaymentStatus'], string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Menunggu persetujuan',
  REJECTED: 'Ditolak',
  APPROVED: 'Siap dibayar',
  PAID: 'Dibayar',
  CANCELLED: 'Dibatalkan',
};
