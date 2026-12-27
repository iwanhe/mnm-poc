import { setTimeout as sleep } from 'node:timers/promises';
import { beforeEach, describe, expect, it } from 'vitest';
import { invoicing } from './support/invoicing.ts';
import { selling } from './support/sales.ts';
import { DAY, stockFixture, YEAR } from './support/stock-fixture.ts';

const f = stockFixture();
const s = selling(f);
const i = invoicing(f, s);
const { http, users, bu, other, balanceOf } = f;
const { as, get, command, ok, make } = s;

let bank: string;
let pph: string;

const line = (invoiceId: string, amount: string, withheld = '0', more: object = {}) => ({
  invoiceId,
  amount,
  withheldRateId: Number(withheld) > 0 ? pph : null,
  withheldAmount: withheld,
  withheldNo: null,
  ...more,
});
const body = (amount: string, allocations: object[] = [], more: object = {}) => ({
  customerId: other.customer,
  businessUnitId: bu.PRT,
  bankAccountId: bank,
  receiptDate: DAY,
  reference: 'TRF-1',
  amount,
  notes: null,
  allocations,
  ...more,
});
const create = (content: object, user = users.fina) =>
  http(user, 'post', 'customer-receipts', content);
const receipt = (amount: string, allocations: object[] = [], more: object = {}) =>
  make('customer-receipts', body(amount, allocations, more), users.fina);
const code = async (content: object) => (await create(content)).body.code;
const detail = (id: string, user = users.fina) => get(`customer-receipts/${id}`, user);
const act = (id: string, name: string, more: object = {}, user = users.fina) =>
  command(`customer-receipts/${id}`, name, more, user);
const allocate = (id: string, lines: object[], allocationDate = DAY) =>
  act(id, 'allocations', { allocationDate, allocations: lines });
const balances = () =>
  Promise.all(['BANK', 'UMCUSTOMER', 'PPHMUKA'].map(async (name) => Number(await balanceOf(name))));
const expectSubledger = async () => {
  const [ledger, gl] = await i.receivables();
  expect(ledger).toBe(gl);
};

let one: string;
let two: string;

/** Dua faktur: 40.000 dan 20.000. */
beforeEach(async () => {
  const account = await f.insert('finance.account', { code: 'BANK', name: 'Bank', type: 'ASSET' });
  bank = await f.insert('finance.bank_account', { code: 'BCA', name: 'BCA', account_id: account });
  const prepaid = await f.insert('finance.account', { code: 'PPHMUKA', name: 'P', type: 'ASSET' });
  pph = await f.insert('finance.tax_rate', {
    code: 'PPH23M',
    name: 'PPh 23 dipotong customer',
    kind: 'WITHHELD',
    rate: '2',
    account_id: prepaid,
  });
  one = await i.invoice('DELIVERY', [await i.delivered('100')]);
  two = await i.invoice('DELIVERY', [await i.delivered('50')]);
});

describe('penerimaan kas dari customer', () => {
  it('melunasi beberapa faktur, dan sisanya menjadi uang muka yang bisa dialokasikan nanti', async () => {
    const id = await receipt('60000', [line(one, '39200', '800'), line(two, '5000')]);
    expect(await detail(id)).toMatchObject({
      status: 'POSTED',
      amount: '60000.00',
      remaining: '15800.00',
      allocations: [
        { invoice: { id: one }, amount: '39200.00', withheldAmount: '800.00' },
        { invoice: { id: two }, amount: '5000.00' },
      ],
      commands: ['allocate', 'cancel'],
    });
    expect(await balances()).toEqual([60000, -15800, 800]);
    expect(await i.receivables()).toEqual([15000, 15000]);
    expect(await get('receivable-invoices', users.fina)).toMatchObject([
      { id: two, outstanding: '15000.00' },
    ]);
    expect(await i.detail(one)).toMatchObject({
      outstanding: '0.00',
      receipts: [{ receipt: { id }, amount: '39200.00', withheldAmount: '800.00' }],
    });
    expect((await get('reports/umur-piutang', users.fina)).rows).toHaveLength(1);

    expect((await allocate(id, [line(two, '15800.01')])).body.code).toBe('RECEIPT_EXCEEDED');
    expect((await allocate(id, [line(two, '15000.01')])).body.code).toBe('ALLOCATION_EXCEEDS');
    await ok(allocate(id, [line(two, '15000')]));
    expect(await balances()).toEqual([60000, -800, 800]);
    expect(await i.receivables()).toEqual([0, 0]);

    // Faktur yang sudah dibayar tidak bisa dibatalkan sebelum alokasinya dibatalkan.
    expect((await i.cancel(one)).body.code).toBe('WRONG_STATUS');
    const { allocations } = await detail(id);
    await ok(act(id, `allocations/${allocations[0].id}/cancel`, { reason: 'Salah faktur' }));
    expect(await balances()).toEqual([60000, -40000, 0]);
    await expectSubledger();
    expect(
      (await act(id, `allocations/${allocations[0].id}/cancel`, { reason: 'Lagi' })).status,
    ).toBe(404);
    await ok(i.cancel(one));
    await expectSubledger();
  });

  it('dibatalkan bersama semua alokasinya', async () => {
    const id = await receipt('60000', [line(one, '40000'), line(two, '20000')]);
    await ok(act(id, 'cancel', { reason: 'Giro ditolak' }));
    expect(await balances()).toEqual([0, 0, 0]);
    expect(await i.receivables()).toEqual([60000, 60000]);
    expect(await detail(id)).toMatchObject({
      status: 'CANCELLED',
      remaining: '0.00',
      allocations: [],
      commands: [],
    });
    expect((await act(id, 'cancel', { reason: 'Lagi' })).body.code).toBe('WRONG_STATUS');
    expect((await allocate(id, [line(one, '1')])).body.code).toBe('WRONG_STATUS');
  });

  it('bukti potong PPh yang menyusul mengurangi sisa piutang, sebatas tarifnya', async () => {
    const id = await receipt('39200', [line(one, '39200')]);
    // 2% dari 40.000 adalah 800, dengan beda pembulatan paling banyak 100.
    await f.query(`update finance.tax_rate set rate = '1' where id = $1`, [pph]);
    expect((await allocate(id, [line(one, '0', '501')])).body.code).toBe('TAX_MISMATCH');
    await f.query(`update finance.tax_rate set rate = '2' where id = $1`, [pph]);
    await ok(allocate(id, [line(one, '0', '700', { withheldNo: 'BP-1' })]));
    await ok(allocate(id, [line(one, '0', '100')]));
    expect(await i.receivables()).toEqual([20000, 20000]);
    expect((await detail(id)).allocations[1]).toMatchObject({ withheldNo: 'BP-1' });
    // Yang sudah dipotong sebelumnya ikut dihitung.
    const other_ = await receipt('1', []);
    await ok(allocate(other_, [line(two, '0', '400')]));
    expect((await allocate(other_, [line(two, '0', '101')])).body.code).toBe('TAX_MISMATCH');
  });

  it('isi dan haknya diperiksa', async () => {
    expect(await code(body('100', [], { receiptDate: '2099-01-01' }))).toBe('DATE_IN_FUTURE');
    expect((await create(body('0'))).status).toBe(400);
    expect(await code(body('100', [line(one, '101')]))).toBe('RECEIPT_EXCEEDED');
    expect(await code(body('100', [line(one, '0')]))).toBe('AMOUNT_REQUIRED');
    expect(await code(body('100', [line(one, '1'), line(one, '1')]))).toBe('LINE_DUPLICATE');
    expect(await code(body('100', [line(one, '1', '1', { withheldRateId: null })]))).toBe(
      'TAX_RATE_REQUIRED',
    );
    expect(await code(body('100', [line(one, '1', '1', { withheldRateId: i.tax.out })]))).toBe(
      'TAX_RATE_INVALID',
    );
    expect(await code(body('100', [line(one, '1')], { businessUnitId: bu.LEM }))).toBe(
      'INVOICE_UNKNOWN',
    );
    const customer = await f.insert('mdm.customer', {
      code: 'C2',
      name: 'Lain',
      payment_term_id: other.term,
    });
    expect(await code(body('100', [line(one, '1')], { customerId: customer }))).toBe(
      'INVOICE_UNKNOWN',
    );
    expect(await code(body('100', [line(one, '1')], { receiptDate: `${YEAR}-03-09` }))).toBe(
      'DATES_INVALID',
    );
    const id = await receipt('100');
    expect((await allocate(id, [line(one, '1')], `${YEAR}-03-09`)).body.code).toBe('DATES_INVALID');
    expect((await allocate(id, [line(one, '1')], '2099-01-01')).body.code).toBe('DATES_INVALID');
    const later = await receipt('100', [], { receiptDate: `${YEAR}-03-11` });
    expect((await allocate(later, [line(one, '1')])).body.code).toBe('DATES_INVALID');
    // PPh ikut dihitung dalam sisa piutangnya.
    expect(await code(body('40000', [line(one, '39900', '200')]))).toBe('ALLOCATION_EXCEEDS');
    await ok(i.cancel(two));
    expect((await allocate(id, [line(two, '1')])).body.code).toBe('WRONG_STATUS');

    const outsider = await f.user('fin-lem', ['FINANCE'], ['LEM']);
    expect((await create(body('100'), outsider)).status).toBe(403);
    expect((await http(outsider, 'get', `customer-receipts/${id}`)).status).toBe(404);
    expect((await get('customer-receipts', outsider)).total).toBe(0);
    expect(await get('receivable-invoices', outsider)).toEqual([]);
    const { version } = await detail(id);
    expect(
      (await http(outsider, 'post', `customer-receipts/${id}/cancel`, { version, reason: 'x' }))
        .status,
    ).toBe(403);
    expect((await detail(id, as.sela)).commands).toEqual([]);
    await f.query('update finance.bank_account set active = false');
    expect((await create(body('100'))).status).toBe(409);
  });

  it('dua penerimaan bersamaan tidak melunasi lebih dari sisa piutangnya', async () => {
    const receipts = [await receipt('30000'), await receipt('30000')];
    const allocations = [line(one, '30000')];
    await f.query('begin');
    await f.query('select 1 from finance.customer_invoice for update');
    const sent = receipts.map((id) =>
      http(users.fina, 'post', `customer-receipts/${id}/allocations`, {
        version: 1,
        allocationDate: DAY,
        allocations,
      }).then(({ status, body: { code } }) => String(code ?? status)),
    );
    await sleep(700);
    await f.query('commit');
    expect((await Promise.all(sent)).sort()).toEqual(['204', 'ALLOCATION_EXCEEDS']);
    expect(await i.receivables()).toEqual([30000, 30000]);
  });
});
