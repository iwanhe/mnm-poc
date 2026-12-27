import type { components } from '@mbms/api-client';

type Schemas = components['schemas'];

export type BillableDocument = Schemas['BillableDocumentDto'];
export type CustomerInvoice = Schemas['CustomerInvoiceDetailDto'];
export type ReceivableInvoice = Schemas['ReceivableInvoiceDto'];
export type CustomerReceipt = Schemas['CustomerReceiptDetailDto'];
export type BillingKind = Schemas['BillingKind'];

export const BILLING_KINDS: Record<BillingKind, string> = {
  DELIVERY: 'Surat jalan',
  PROGRESS: 'Klaim progres',
  RETENTION: 'Retensi',
};

export const CUSTOMER_INVOICE_STATUSES: Record<Schemas['CustomerInvoiceStatus'], string> = {
  POSTED: 'Terbit',
  CANCELLED: 'Dibatalkan',
};

/** Yang bisa digabung di satu faktur: satu jenis, customer, BU, dan proyek. */
export const invoiceGroupOf = ({ kind, customer, businessUnit, contract }: BillableDocument) =>
  [kind, customer.id, businessUnit.id, ...(kind === 'DELIVERY' ? [] : [contract.id])].join('/');

export const isDue = ({ billableFrom }: BillableDocument, today: string): boolean =>
  billableFrom !== null && billableFrom <= today;

export const RECEIPT_STATUSES: Record<Schemas['CustomerInvoiceStatus'], string> = {
  POSTED: 'Diterima',
  CANCELLED: 'Dibatalkan',
};

export type CreditNote = Schemas['CreditNoteDetailDto'];

export const CREDIT_NOTE_STATUSES: Record<Schemas['CreditNoteStatus'], string> = {
  SUBMITTED: 'Menunggu persetujuan',
  POSTED: 'Berlaku',
  REJECTED: 'Ditolak',
  CANCELLED: 'Dibatalkan',
};
