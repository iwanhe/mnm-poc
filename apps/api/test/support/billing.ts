import { beforeEach } from 'vitest';
import type { stockFixture } from './stock-fixture.ts';
import { DAY } from './stock-fixture.ts';
import type { SignedInUser } from './test-users.ts';

/** Faktur vendor di atas `stockFixture`. `fina` mencatat, `fini` yang memutuskan. */
export function billing(f: ReturnType<typeof stockFixture>) {
  const { http, users, other, bu, insert } = f;
  const as = {} as Record<'fini', SignedInUser>;
  const tax: Record<string, string> = {};

  beforeEach(async () => {
    as.fini = await f.user('fini', ['FINANCE'], ['PRT', 'LEM', 'ENG']);
    for (const [code, kind, rate, type] of [
      ['PPN11', 'VAT_INPUT', '11', 'ASSET'],
      ['PPH23', 'WITHHOLDING', '2', 'LIABILITY'],
    ]) {
      const account = await insert('finance.account', { code: `AKUN-${code}`, name: code, type });
      tax[code!] = await insert('finance.tax_rate', {
        code,
        name: code,
        kind,
        rate,
        account_id: account,
      });
    }
  });

  const get = async (path: string, user = users.fina) =>
    (await http(user, 'get', path).expect(200)).body;
  const unbilled = () => get('unbilled-receipts');
  const body = (
    receipts: { receiptId: string; qty: string; unitPrice: string }[],
    more: object = {},
  ) => ({
    vendorId: other.vendor,
    businessUnitId: bu.PRT,
    vendorInvoiceNo: 'INV-001',
    invoiceDate: DAY,
    postingDate: DAY,
    paymentTermId: other.term,
    vatRateId: null,
    vatAmount: null,
    withholdingRateId: null,
    withholdingAmount: null,
    notes: null,
    receipts,
    expenses: [],
    ...more,
  });
  const create = (content: object, user = users.fina) =>
    http(user, 'post', 'vendor-invoices', content);
  const detail = (id: string) => get(`vendor-invoices/${id}`);
  const act = async (id: string, name: string, more: object = {}, user = users.fina) =>
    http(user, 'post', `vendor-invoices/${id}/${name}`, {
      version: (await detail(id)).version,
      ...more,
    });

  /** Saldo penerimaan belum ditagih di buku pembantu harus sama dengan di GL. */
  const accrued = async () => {
    const [ledger, gl] = await Promise.all([
      f.number(`select coalesce(sum(amount - billed_amount), 0)::float8::text as n
                  from procurement.receipt_billing`),
      f.balanceOf('GRIR'),
    ]);
    return [Number(ledger), 0 - Number(gl)];
  };

  return { as, tax, get, unbilled, body, create, detail, act, accrued };
}
