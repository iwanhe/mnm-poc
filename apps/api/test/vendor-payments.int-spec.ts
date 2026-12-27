import { setTimeout as sleep } from 'node:timers/promises';
import { beforeEach, describe, expect, it } from 'vitest';
import { billing } from './support/billing.ts';
import { purchasing } from './support/purchasing.ts';
import { DAY, stockFixture } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const p = purchasing(f);
const b = billing(f);
const { http, users, bu, other, balanceOf } = f;
const { ok } = p;
const fini = () => b.as.fini;

let bank: string;
let expense: string;

const get = (path: string, user = users.fina) => b.get(path, user);
const detail = (id: string) => get(`vendor-payments/${id}`);
const act = async (id: string, name: string, more: object = {}, user = users.fina) =>
  http(user, 'post', `vendor-payments/${id}/${name}`, {
    version: (await detail(id)).version,
    ...more,
  });
const body = (invoices: [string, string][], more: object = {}) => ({
  vendorId: other.vendor,
  businessUnitId: bu.PRT,
  bankAccountId: bank,
  invoices: invoices.map(([invoiceId, amount]) => ({ invoiceId, amount })),
  advanceAmount: null,
  orderId: null,
  notes: null,
  ...more,
});
const create = (content: object, user = users.fina) =>
  http(user, 'post', 'vendor-payments', content);
const made = async (content: object): Promise<string> => {
  const response = await create(content);
  expect(response.body).toMatchObject({ id: expect.any(String) });
  return response.body.id;
};
const paid = { paymentDate: DAY, reference: 'TRX-1' };
const settle = async (id: string) => {
  await ok(act(id, 'submit'));
  await ok(f.approve(id, fini()));
  await ok(act(id, 'pay', paid));
};
let no = 0;
/** Faktur biaya umum yang sudah menjadi utang. */
const owed = async (amount: string, more: object = {}): Promise<string> => {
  const response = await b.create(
    b.body([], {
      vendorInvoiceNo: `F-${++no}`,
      expenses: [
        {
          accountId: expense,
          departmentId: null,
          description: 'Sewa',
          qty: '1',
          unitPrice: amount,
        },
      ],
      ...more,
    }),
  );
  const { id } = response.body;
  await ok(b.act(id, 'submit'));
  await ok(f.approve(id, fini()));
  return id;
};
const balances = () =>
  Promise.all(['UTANG', 'UMVENDOR', 'BANK'].map(async (code) => Number(await balanceOf(code))));
const balance = async (id: string) => {
  const { balance: now } = await b.detail(id);
  return [now.paid, now.applied, now.pending, now.outstanding].map(Number);
};
/** Sisa utang per faktur harus sama dengan akun utang di GL. */
const expectSubledger = async () => {
  const sum = await f.number(
    `select coalesce(sum(outstanding), 0)::float8::text as n from finance.vendor_invoice_balance`,
  );
  expect(0 - Number(await balanceOf('UTANG'))).toBe(Number(sum));
};

beforeEach(async () => {
  const account = await f.insert('finance.account', { code: 'BANK', name: 'Bank', type: 'ASSET' });
  bank = await f.insert('finance.bank_account', { code: 'BCA', name: 'BCA', account_id: account });
  expense = await f.insert('finance.account', { code: 'SEWA', name: 'Sewa', type: 'EXPENSE' });
});

describe('pembayaran vendor', () => {
  it('membayar beberapa faktur, sebagian, setelah disetujui Finance lain', async () => {
    const [one, two] = [await owed('1000'), await owed('500')];
    const id = await made(
      body([
        [one, '400'],
        [two, '500'],
      ]),
    );
    expect(await detail(id)).toMatchObject({
      status: 'DRAFT',
      kind: 'INVOICE',
      amount: '900.00',
      commands: ['update', 'submit', 'cancel'],
      lines: [{ outstanding: '1000.00', amount: '400.00' }, { outstanding: '500.00' }],
    });
    expect((await act(id, 'pay', paid)).body.code).toBe('WRONG_STATUS');
    await ok(act(id, 'submit'));
    expect(await balance(one)).toEqual([0, 0, 400, 1000]);
    expect((await f.approve(id, users.fina)).status).not.toBe(204);
    expect((await get(`vendor-payments/${id}`, fini())).commands).toEqual([]);
    await ok(f.approve(id, fini()));
    // Disetujui belum berarti uangnya keluar.
    expect(await balances()).toEqual([-1500, 0, 0]);
    expect(await balance(one)).toEqual([0, 0, 400, 1000]);
    expect((await act(id, 'pay', { ...paid, paymentDate: '2099-01-01' })).body.code).toBe(
      'DATE_IN_FUTURE',
    );
    await ok(act(id, 'pay', paid));
    expect(await detail(id)).toMatchObject({
      status: 'PAID',
      reference: 'TRX-1',
      paymentDate: DAY,
      commands: ['cancel'],
    });
    expect(await balances()).toEqual([-600, 0, -900]);
    expect(await balance(one)).toEqual([400, 0, 0, 600]);
    expect(await get('payable-invoices')).toMatchObject([{ id: one, payable: '600.00' }]);
    await expectSubledger();

    // Fakturnya tidak bisa dibatalkan selama masih ada pembayarannya.
    expect((await b.act(one, 'cancel', { reason: 'Salah' })).body.code).toBe('WRONG_STATUS');
    await ok(act(id, 'cancel', { reason: 'Transfer ditolak' }));
    expect(await balances()).toEqual([-1500, 0, 0]);
    await ok(b.act(one, 'cancel', { reason: 'Salah' }));
    await expectSubledger();
  });

  it('tidak bisa melebihi sisa utang, juga yang diajukan bersamaan', async () => {
    const invoice = await owed('1000');
    const over = await made(body([[invoice, '1000.01']]));
    expect((await act(over, 'submit')).body.code).toBe('PAYMENT_EXCEEDS');
    const [one, two] = [await made(body([[invoice, '600']])), await made(body([[invoice, '600']]))];
    const versions = await Promise.all([one, two].map(async (id) => (await detail(id)).version));
    // Fakturnya ditahan, jadi keduanya sampai di kunci yang sama sebelum salah satu selesai.
    await f.query('begin');
    await f.query('select 1 from finance.vendor_invoice for update');
    const sent = [one, two].map((id, index) =>
      http(users.fina, 'post', `vendor-payments/${id}/submit`, { version: versions[index] }).then(
        (response) => response.status,
      ),
    );
    await sleep(700);
    await f.query('commit');
    expect((await Promise.all(sent)).sort()).toEqual([204, 409]);
    expect(await get('payable-invoices')).toMatchObject([{ payable: '400.00' }]);
    expect((await b.act(invoice, 'cancel', { reason: 'Salah' })).body.code).toBe('WRONG_STATUS');
  });

  it('di atas Rp50 juta juga disetujui Direktur, dan yang ditolak bisa diubah', async () => {
    const invoice = await owed('60000000');
    // Faktur di atas batas juga menunggu Direktur.
    await ok(f.approve(invoice, p.as.dira));
    const id = await made(body([[invoice, '50000000.01']]));
    await ok(act(id, 'submit'));
    await ok(f.approve(id, fini()));
    expect((await detail(id)).status).toBe('SUBMITTED');
    const { body: inbox } = await http(p.as.dira, 'get', 'approvals/inbox');
    await ok(
      http(p.as.dira, 'post', `approvals/steps/${inbox[0].stepId}/reject`, { reason: 'Tunda' }),
    );
    const save = async (content: object) =>
      http(users.fina, 'put', `vendor-payments/${id}`, {
        ...content,
        version: (await detail(id)).version,
      });
    expect((await save(body([], { advanceAmount: '1' }))).body.code).toBe('KIND_FIXED');
    await ok(save(body([[invoice, '50000000']])));
    await settle(id);
    expect((await detail(id)).status).toBe('PAID');
  });

  it('isi dan haknya diperiksa', async () => {
    const invoice = await owed('1000');
    const code = async (content: object) => (await create(content)).body.code;
    expect(await code(body([]))).toBe('LINES_REQUIRED');
    expect(await code(body([[invoice, '1']], { advanceAmount: '1' }))).toBe('LINES_REQUIRED');
    expect(
      await code(
        body([
          [invoice, '1'],
          [invoice, '2'],
        ]),
      ),
    ).toBe('LINE_DUPLICATE');
    expect(await code(body([[invoice, '1']], { businessUnitId: bu.LEM }))).toBe('INVOICE_UNKNOWN');
    expect((await create(body([[invoice, '0']]))).status).toBe(400);
    const finlem = await f.user('finlem', ['FINANCE'], ['LEM']);
    expect((await create(body([[invoice, '1']]), finlem)).status).toBe(403);
    const id = await made(body([[invoice, '1']]));
    await http(finlem, 'get', `vendor-payments/${id}`).expect(404);
    expect(
      (await http(finlem, 'post', `vendor-payments/${id}/submit`, { version: 1 })).status,
    ).toBe(403);
    expect(await get('payable-invoices', finlem)).toEqual([]);
    expect((await get('vendor-payments', finlem)).total).toBe(0);
    await f.query(`update finance.bank_account set active = false`);
    expect((await act(id, 'submit')).body.message).toContain('nonaktif');
  });
});

describe('uang muka vendor', () => {
  const advance = (amount: string, more: object = {}) =>
    made(body([], { advanceAmount: amount, ...more }));
  const apply = async (invoiceId: string, paymentId: string, amount: string, more: object = {}) =>
    http(users.fina, 'post', `vendor-invoices/${invoiceId}/advances`, {
      version: (await b.detail(invoiceId)).version,
      paymentId,
      amount,
      applicationDate: DAY,
      ...more,
    });

  it('dicatat terpisah, lalu dipotong dari faktur', async () => {
    const id = await advance('700');
    const invoice = await owed('1000');
    expect((await apply(invoice, id, '1')).body.code).toBe('WRONG_STATUS');
    await settle(id);
    expect(await balances()).toEqual([-1000, 700, -700]);
    expect(await get('vendor-advances')).toMatchObject([{ id, remaining: '700.00' }]);
    expect((await apply(invoice, id, '701')).body.code).toBe('ADVANCE_EXCEEDED');
    expect((await apply(invoice, id, '1', { applicationDate: '2099-01-01' })).body.code).toBe(
      'DATES_INVALID',
    );
    await ok(apply(invoice, id, '600'));
    expect(await balances()).toEqual([-400, 100, -700]);
    expect(await balance(invoice)).toEqual([0, 600, 0, 400]);
    expect((await detail(id)).remaining).toBe('100.00');
    const small = await owed('50');
    expect((await apply(small, id, '51')).body.code).toBe('PAYMENT_EXCEEDS');
    await expectSubledger();

    expect((await act(id, 'cancel', { reason: 'Salah' })).body.code).toBe('WRONG_STATUS');
    const { payments, version } = await b.detail(invoice);
    expect(payments).toMatchObject([{ kind: 'ADVANCE', amount: '600.00', date: DAY }]);
    const undo = (at: number) =>
      http(users.fina, 'post', `vendor-invoices/${invoice}/advances/${payments[0].id}/cancel`, {
        version: at,
        reason: 'Salah faktur',
      });
    await ok(undo(version));
    expect((await undo(version + 1)).body.code).toBe('WRONG_STATUS');
    expect(await balances()).toEqual([-1050, 700, -700]);
    await ok(act(id, 'cancel', { reason: 'Vendor mengembalikan' }));
    expect(await balances()).toEqual([-1050, 0, 0]);
    expect(await get('vendor-advances')).toEqual([]);
    await expectSubledger();
  });

  it('hanya untuk faktur vendor dan BU yang sama', async () => {
    const id = await advance('700');
    await settle(id);
    const lem = await owed('1000', { businessUnitId: bu.LEM });
    expect((await apply(lem, id, '1')).body.code).toBe('ADVANCE_UNKNOWN');
  });

  it('untuk satu PO tidak lebih dari nilai PO-nya', async () => {
    const pr = await p.requisition([['TINTA', '10']]);
    const line = { requisitionLineId: pr.line('TINTA'), qty: '10', unitPrice: '100' };
    const orderId = await p.make('purchase-orders', p.orderBody([line]));
    const early = await advance('100', { orderId });
    expect((await act(early, 'submit')).body.code).toBe('WRONG_STATUS');
    await p.approveOrder(orderId);
    await ok(act(early, 'submit'));
    const more = await advance('901', { orderId });
    expect((await act(more, 'submit')).body.code).toBe('ADVANCE_EXCEEDS_ORDER');
    expect(
      (await create(body([], { advanceAmount: '1', orderId, businessUnitId: bu.LEM }))).body.code,
    ).toBe('ORDER_UNKNOWN');
  });
});

describe('umur utang', () => {
  const report = (user: SignedInUser = users.fina) => get('reports/umur-utang?pageSize=50', user);

  it('membagi sisa utang menurut lamanya lewat jatuh tempo', async () => {
    const invoice = await owed('1000');
    await settle(await made(body([[invoice, '300']])));
    const overdue = async (days: number) => {
      await f.query(
        `update finance.vendor_invoice
            set due_date = (now() at time zone 'Asia/Jakarta')::date - $1::int`,
        [days],
      );
      const { rows } = await report();
      expect(rows).toHaveLength(1);
      return rows[0].slice(7, 12).map(Number);
    };
    expect(await overdue(0)).toEqual([700, 0, 0, 0, 0]);
    expect(await overdue(1)).toEqual([0, 700, 0, 0, 0]);
    expect(await overdue(30)).toEqual([0, 700, 0, 0, 0]);
    expect(await overdue(31)).toEqual([0, 0, 700, 0, 0]);
    expect(await overdue(90)).toEqual([0, 0, 0, 700, 0]);
    expect(await overdue(91)).toEqual([0, 0, 0, 0, 700]);
  });
});
