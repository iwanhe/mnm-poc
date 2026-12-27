import type { Tx } from '../../platform/db/db.service.js';
import { constantSql } from '../../platform/db/sql.js';

/** Halaman dokumen asal jurnal. Web memetakannya ke alamatnya. */
export const SOURCE_PAGES = [
  'GOODS_RECEIPT',
  'PURCHASE_ORDER',
  'ISSUE_REQUEST',
  'TRANSFER',
  'STOCK_COUNT',
  'TOOL_LOAN',
  'JOB',
  'PROJECT',
  'WORK_ORDER',
  'DELIVERY',
  'CUSTOMER_RETURN',
  'VENDOR_INVOICE',
  'VENDOR_PAYMENT',
  'CUSTOMER_INVOICE',
  'CUSTOMER_RECEIPT',
  'CREDIT_NOTE',
  'MANUAL_JOURNAL',
  'FISCAL_PERIOD',
] as const;
export type SourcePage = (typeof SOURCE_PAGES)[number];

export interface JournalSource {
  page: SourcePage;
  id: string;
  docNo: string;
}

/** `d` dokumen yang punya halaman, `s` sumber yang disebut jurnal atau kartu stok. */
const document = (
  page: SourcePage,
  table: string,
  no: string,
  join = 'd.id = s.id',
  source = table,
) => ({
  page,
  query: `select d.id, d.${no} as "docNo" from ${source} s join ${table} d on ${join}`,
});

const invoice = document('VENDOR_INVOICE', 'finance.vendor_invoice', 'invoice_no');
const delivery = document('DELIVERY', 'sales.delivery', 'delivery_no');
const jobOf = (source: string) =>
  document('JOB', 'production.job', 'job_no', 'd.id = s.job_id', source);
const jobReport = jobOf('production.production_report');
const jobClosing = jobOf('production.job_closing');
const period = {
  page: 'FISCAL_PERIOD' as const,
  query: `select d.id, to_char(d.month, 'YYYY-MM') as "docNo"
            from finance.month_end_run s join finance.fiscal_period d on d.id = s.fiscal_period_id`,
};

/** Sumber jurnal, dan sumber transaksi stok di balik jurnalnya. */
const DOCUMENTS: Record<string, { page: SourcePage; query: string }> = {
  VENDOR_INVOICE: invoice,
  VENDOR_INVOICE_CANCELLATION: invoice,
  VENDOR_PAYMENT: document('VENDOR_PAYMENT', 'finance.vendor_payment', 'payment_no'),
  ADVANCE_APPLICATION: document(
    'VENDOR_PAYMENT',
    'finance.vendor_payment',
    'payment_no',
    'd.id = s.vendor_payment_id',
    'finance.advance_application',
  ),
  CUSTOMER_INVOICE: document('CUSTOMER_INVOICE', 'finance.customer_invoice', 'invoice_no'),
  CUSTOMER_RECEIPT: document('CUSTOMER_RECEIPT', 'finance.customer_receipt', 'receipt_no'),
  RECEIPT_ALLOCATION: document(
    'CUSTOMER_RECEIPT',
    'finance.customer_receipt',
    'receipt_no',
    'd.id = s.customer_receipt_id',
    'finance.receipt_allocation',
  ),
  CREDIT_NOTE: document('CREDIT_NOTE', 'finance.credit_note', 'note_no'),
  MANUAL_JOURNAL: document('MANUAL_JOURNAL', 'finance.manual_journal', 'document_no'),
  COST_ALLOCATION: period,
  PROJECT_REVENUE: document(
    'PROJECT',
    'engineering.project',
    'project_no',
    'd.id = s.project_id',
    'finance.project_revenue',
  ),
  PRODUCTION_REPORT: jobReport,
  LP: jobReport,
  JOB_CLOSING: jobClosing,
  JC: jobClosing,
  JO: document('JOB', 'production.job', 'job_no'),
  WORK_ORDER_REPORT: {
    page: 'WORK_ORDER',
    query: `select d.id, d.wo_no as "docNo" from engineering.work_order_report s
              join engineering.work_order_operation o on o.id = s.operation_id
              join engineering.work_order d on d.id = o.work_order_id`,
  },
  WO: document('WORK_ORDER', 'engineering.work_order', 'wo_no'),
  SERVICE_RECEIPT: {
    page: 'PURCHASE_ORDER',
    query: `select d.id, d.po_no as "docNo" from procurement.service_receipt s
              join procurement.purchase_order_line l on l.id = s.order_line_id
              join procurement.purchase_order d on d.id = l.order_id`,
  },
  DELIVERY: delivery,
  SJ: delivery,
  RT: document('CUSTOMER_RETURN', 'sales.customer_return', 'return_no'),
  GR: document('GOODS_RECEIPT', 'procurement.goods_receipt', 'gr_no'),
  IQ: document('ISSUE_REQUEST', 'inventory.issue_request', 'request_no'),
  TR: document('TRANSFER', 'inventory.stock_transfer', 'transfer_no'),
  SC: document('STOCK_COUNT', 'inventory.stock_count', 'count_no'),
  TL: document('TOOL_LOAN', 'inventory.tool_loan', 'loan_no'),
};

/** Dokumen asal satu jurnal, atau null bila tidak punya halaman sendiri (REQ-24.5). */
export async function sourceOf(
  tx: Tx,
  { sourceType, sourceId }: { sourceType: string; sourceId: string },
): Promise<JournalSource | null> {
  let source = { type: sourceType, id: sourceId };
  if (sourceType === 'STOCK_POSTING') {
    const [ledger] = await tx.$queryRaw<{ type: string; id: string }[]>`
      select source_type as type, source_id as id from inventory.stock_ledger
       where posting_id = ${sourceId}::uuid and source_id is not null limit 1`;
    if (!ledger) return null;
    source = ledger;
  }
  const found = Object.hasOwn(DOCUMENTS, source.type) ? DOCUMENTS[source.type] : undefined;
  if (!found) return null;
  const [row] = await tx.$queryRaw<{ id: string; docNo: string }[]>`
    ${constantSql(found.query)} where s.id = ${source.id}::uuid`;
  return row ? { page: found.page, ...row } : null;
}
