import type { Tx } from '../../platform/db/db.service.js';
import type { Decimal } from '../../platform/db/sql.js';
import type { InvoicePaymentDto } from './vendor-invoices.dto.js';

type Amount = InstanceType<typeof Decimal>;

export interface InvoiceBalance {
  id: string;
  paid: Amount;
  applied: Amount;
  /** Sudah diajukan untuk dibayar, dan uangnya belum keluar. */
  pending: Amount;
  outstanding: Amount;
}

/** Hanya faktur yang sudah dibukukan. */
export const balancesOf = (tx: Tx, ids: string[]): Promise<InvoiceBalance[]> =>
  tx.$queryRaw<InvoiceBalance[]>`
    select vendor_invoice_id as id, paid, applied, pending, outstanding
      from finance.vendor_invoice_balance where vendor_invoice_id = any(${ids}::uuid[])`;

/** Kunci dengan urutan tetap, sebelum membaca sisa utangnya. */
export async function lockInvoices(tx: Tx, ids: string[]): Promise<void> {
  await tx.$queryRaw`
    select id from finance.vendor_invoice where id = any(${ids}::uuid[]) order by id for update`;
}

/** Pembayaran dan potongan uang muka satu faktur, yang terbaru lebih dulu. */
export async function paymentsOf(tx: Tx, invoiceId: string): Promise<InvoicePaymentDto[]> {
  const rows = await tx.$queryRaw<
    {
      id: string;
      paymentId: string;
      paymentNo: string;
      kind: InvoicePaymentDto['kind'];
      status: InvoicePaymentDto['status'];
      date: Date | null;
      amount: Amount;
    }[]
  >`
    select l.id, v.id as "paymentId", v.payment_no as "paymentNo", 'PAYMENT' as kind, v.status,
           v.payment_date as date, l.amount
      from finance.vendor_payment_line l join finance.vendor_payment v on v.id = l.vendor_payment_id
     where l.vendor_invoice_id = ${invoiceId}::uuid and v.status <> 'CANCELLED'
    union all
    select a.id, v.id, v.payment_no, 'ADVANCE', 'PAID', a.application_date, a.amount
      from finance.advance_application a join finance.vendor_payment v on v.id = a.vendor_payment_id
     where a.vendor_invoice_id = ${invoiceId}::uuid and a.status = 'POSTED'
     order by 1 desc`;
  return rows.map(({ paymentId, paymentNo, date, amount, ...row }) => ({
    ...row,
    payment: { id: paymentId, docNo: paymentNo },
    date: date && date.toISOString().slice(0, 10),
    amount: amount.toFixed(2),
  }));
}
