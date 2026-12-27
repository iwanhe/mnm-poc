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
