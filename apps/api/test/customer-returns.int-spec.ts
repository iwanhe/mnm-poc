import { setTimeout as sleep } from 'node:timers/promises';
import { beforeEach, describe, expect, it } from 'vitest';
import { invoicing } from './support/invoicing.ts';
import { selling } from './support/sales.ts';
import { DAY, stockFixture, YEAR } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const s = selling(f);
const i = invoicing(f, s);
const { http, users, item, balanceOf, onHand } = f;
const { as, get, command, ok, make } = s;

let fini: SignedInUser;
let delivery: string;
let line: string;

const body = (qty: string, more: object = {}) => ({
  deliveryId: delivery,
  receivedDate: DAY,
  reference: 'SJ-R1',
  reason: 'Warna tidak sesuai',
  lines: [{ deliveryLineId: line, qty }],
  ...more,
});
const send = (content: object, user = users.gudang) =>
  http(user, 'post', 'customer-returns', content);
const code = async (content: object) => (await send(content)).body.code;
const returned = (qty: string, more: object = {}) =>
  make('customer-returns', body(qty, more), users.gudang);
const detail = (id: string, user = users.fina) => get(`customer-returns/${id}`, user);
const decide = async (id: string, status = 'REJECT', index = 0) => {
  const { lot } = (await detail(id)).lines[index];
  await ok(command(`lots/${lot.id}`, 'status', { status, note: 'Uji' }, users.qc));
};
const note = (more: object, user = users.fina) =>
  http(user, 'post', 'credit-notes', {
    returnId: null,
    invoiceId: null,
    amount: null,
    creditDate: DAY,
    reason: 'Retur',
    taxNoteNo: null,
    ...more,
  });
const noted = async (more: object): Promise<string> => {
  const response = await note(more);
  expect(response.body).toMatchObject({ id: expect.any(String) });
  return response.body.id;
};
const noteOf = (id: string, user = users.fina) => get(`credit-notes/${id}`, user);
const balances = () =>
  Promise.all(
    ['PIUTANG', 'RETUR', 'PPNK', 'HPP'].map(async (name) => Number(await balanceOf(name))),
  );
const expectSubledger = async () => {
  const [ledger, gl] = await i.receivables();
  expect(ledger).toBe(gl);
};

/** 100 BOX seharga 400, dengan harga pokok 300. */
beforeEach(async () => {
  fini = await f.user('fini', ['FINANCE'], ['PRT', 'LEM', 'ENG']);
});

describe('retur customer', () => {
  beforeEach(async () => {
    delivery = await i.delivered('100');
    line = (await get(`deliveries/${delivery}`)).lines[0].id;
  });

  it('barangnya kembali ditahan dengan nilai aslinya', async () => {
    expect(await balanceOf('HPP')).toBe('30000');
    expect((await get(`deliveries/${delivery}`, users.gudang)).commands).toEqual(['return']);
    // Harga rata-rata yang berubah tidak memengaruhi nilai returnya.
    await f.receive('BOX', '900', '900', { locationId: f.loc['PRT-FG'] });
    const id = await returned('40');
    expect(await onHand('BOX', 'PRT-HOLD')).toBe('40');
    expect(await onHand('BOX', 'PRT-IN_TRANSIT')).toBe('0');
    expect(await balanceOf('HPP')).toBe('18000');
    await f.expectReconciled();
    expect(await detail(id)).toMatchObject({
      delivery: { id: delivery },
      reason: 'Warna tidak sesuai',
      inspected: true,
      creditNote: null,
      canCredit: true,
      lines: [{ qty: '40', amount: '16000.00', lot: null }],
    });
    expect((await detail(id, users.gudang)).lines[0].amount).toBeNull();
    expect((await detail(id, users.gudang)).canCredit).toBe(false);
    expect((await get(`deliveries/${delivery}`)).lines[0].qtyReturned).toBe('40');
    expect(await code(body('60.1'))).toBe('RETURN_EXCEEDS');
    await returned('60');
    expect(await balanceOf('HPP')).toBe('0');
    await f.expectReconciled();
    expect((await get(`deliveries/${delivery}`, users.gudang)).commands).toEqual([]);
    expect((await get('customer-returns?search=SJ-R1')).total).toBe(2);
  });

  it('isi dan haknya diperiksa', async () => {
    expect(await code(body('1', { receivedDate: `${YEAR}-03-09` }))).toBe('DATES_INVALID');
    expect(await code(body('1', { receivedDate: '2099-01-01' }))).toBe('DATES_INVALID');
    const twice = { deliveryLineId: line, qty: '1' };
    expect(await code(body('1', { lines: [twice, twice] }))).toBe('LINE_DUPLICATE');
    expect(await code(body('1', { lines: [{ ...twice, deliveryLineId: delivery }] }))).toBe(
      'LINE_UNKNOWN',
    );
    await f.query(
      `update sales.delivery set status = 'CANCELLED', received_date = null,
      receiver_name = null where id = $1`,
      [delivery],
    );
    expect(await code(body('1'))).toBe('WRONG_STATUS');
    expect((await send(body('1'), users.gudangEng)).status).toBe(403);
    expect((await send(body('1'), as.sela)).status).toBe(403);
    await f.query(
      `update sales.delivery set status = 'CONFIRMED', received_date = $2,
      receiver_name = 'x' where id = $1`,
      [delivery, DAY],
    );
    const id = await returned('1');
    expect((await http(users.gudangEng, 'get', `customer-returns/${id}`)).status).toBe(404);
    expect((await get('customer-returns', users.gudangEng)).total).toBe(0);
  });

  it('dua retur bersamaan tidak melebihi kirimannya', async () => {
    await f.query('begin');
    await f.query('select 1 from sales.delivery for update');
    const sent = [1, 2].map(() => send(body('60')).then((r) => r.body.code ?? r.status));
    await sleep(700);
    await f.query('commit');
    expect((await Promise.all(sent)).map(String).sort()).toEqual(['201', 'RETURN_EXCEEDS']);
    expect(await onHand('BOX', 'PRT-HOLD')).toBe('60');
  });
});

describe('nota kredit', () => {
  let invoice: string;

  beforeEach(async () => {
    delivery = await i.delivered('100');
    line = (await get(`deliveries/${delivery}`)).lines[0].id;
  });

  it('atas retur, setelah difaktur dan disetujui Finance lain', async () => {
    const id = await returned('40');
    expect((await note({ returnId: id })).body.message).toMatch(/belum difaktur/);
    invoice = await i.invoice('DELIVERY', [delivery], { vatRateId: i.tax.out });
    expect(await balances()).toEqual([44400, 0, -4400, 18000]);
    const credit = await noted({ returnId: id, taxNoteNo: 'NR-1' });
    expect(await noteOf(credit)).toMatchObject({
      status: 'SUBMITTED',
      invoice: { id: invoice },
      customerReturn: { id },
      netAmount: '16000.00',
      vatAmount: '1760.00',
      totalAmount: '17760.00',
      commands: ['withdraw'],
    });
    expect((await noteOf(credit, fini)).commands).toEqual([]);
    expect(await i.receivables()).toEqual([44400, 44400]);
    expect((await note({ returnId: id })).body.message).toMatch(/sudah punya nota kredit/);
    expect((await i.cancel(invoice)).body.code).toBe('WRONG_STATUS');
    expect((await f.approve(credit, users.fina)).status).not.toBe(204);
    await ok(f.approve(credit, fini));
    expect(await balances()).toEqual([26640, 16000, -2640, 18000]);
    expect(await i.detail(invoice)).toMatchObject({
      outstanding: '26640.00',
      credits: [{ note: { id: credit }, status: 'POSTED', amount: '17760.00' }],
    });
    expect((await detail(id)).canCredit).toBe(false);
    await expectSubledger();

    await ok(command(`credit-notes/${credit}`, 'cancel', { reason: 'Salah' }, users.fina));
    expect(await balances()).toEqual([44400, 0, -4400, 18000]);
    await expectSubledger();
    expect(
      (await command(`credit-notes/${credit}`, 'cancel', { reason: 'Lagi' }, users.fina)).body.code,
    ).toBe('WRONG_STATUS');
    await ok(i.cancel(invoice));
  });

  it('administratif, sampai seluruh nilai fakturnya tanpa sisa pembulatan', async () => {
    invoice = await i.invoice('DELIVERY', [delivery], { vatRateId: i.tax.out });
    for (const amount of ['13333', '13333']) {
      await ok(f.approve(await noted({ invoiceId: invoice, amount }), fini));
    }
    expect((await note({ invoiceId: invoice, amount: '13335' })).body.code).toBe('CREDIT_EXCEEDS');
    await ok(f.approve(await noted({ invoiceId: invoice, amount: '13334' }), fini));
    expect(await balances()).toEqual([0, 40000, 0, 30000]);
    await expectSubledger();
  });

  it('faktur yang sudah dibayar harus dibuka dulu alokasinya, juga saat disetujui', async () => {
    invoice = await i.invoice('DELIVERY', [delivery]);
    const pending = await noted({ invoiceId: invoice, amount: '10000' });
    const account = await f.insert('finance.account', { code: 'BANK', name: 'B', type: 'ASSET' });
    const bank = await f.insert('finance.bank_account', {
      code: 'BCA',
      name: 'BCA',
      account_id: account,
    });
    const receipt = await make(
      'customer-receipts',
      {
        customerId: f.other.customer,
        businessUnitId: f.bu.PRT,
        bankAccountId: bank,
        receiptDate: DAY,
        reference: 'T',
        amount: '35000',
        notes: null,
        allocations: [
          {
            invoiceId: invoice,
            amount: '35000',
            withheldRateId: null,
            withheldAmount: '0',
            withheldNo: null,
          },
        ],
      },
      users.fina,
    );
    expect((await note({ invoiceId: invoice, amount: '5001' })).body.code).toBe('ALREADY_PAID');
    expect((await f.approve(pending, fini)).body.code).toBe('ALREADY_PAID');
    await ok(command(`customer-receipts/${receipt}`, 'cancel', { reason: 'x' }, users.fina));
    await ok(f.approve(pending, fini));
    await expectSubledger();
  });

  it('di atas Rp50 juta juga disetujui Direktur, dan yang ditolak atau ditarik tidak berlaku', async () => {
    f.allowMismatch();
    await f.query('update sales.delivery_line set amount = 60000000');
    invoice = await i.invoice('DELIVERY', [delivery]);
    const big = await noted({ invoiceId: invoice, amount: '50000000.01' });
    await ok(f.approve(big, fini));
    expect((await noteOf(big)).status).toBe('SUBMITTED');
    const { body: inbox } = await http(as.dira, 'get', 'approvals/inbox');
    await ok(http(as.dira, 'post', `approvals/steps/${inbox[0].stepId}/reject`, { reason: 'T' }));
    expect(await noteOf(big)).toMatchObject({ status: 'REJECTED', commands: [] });
    const small = await noted({ invoiceId: invoice, amount: '50000000' });
    await ok(command(`credit-notes/${small}`, 'withdraw', {}, users.fina));
    expect((await noteOf(small)).status).toBe('CANCELLED');
    const again = await noted({ invoiceId: invoice, amount: '50000000' });
    await ok(f.approve(again, fini));
    expect((await noteOf(again)).status).toBe('POSTED');
  });

  it('isi dan haknya diperiksa', async () => {
    invoice = await i.invoice('DELIVERY', [delivery]);
    const wrong = async (more: object) => (await note(more)).body.code;
    const own = { invoiceId: invoice, amount: '1' };
    expect(await wrong({})).toBe('SOURCE_REQUIRED');
    expect(await wrong({ invoiceId: invoice })).toBe('SOURCE_REQUIRED');
    expect(await wrong({ returnId: invoice, amount: '1' })).toBe('SOURCE_REQUIRED');
    expect(await wrong({ ...own, creditDate: `${YEAR}-03-09` })).toBe('DATES_INVALID');
    expect(await wrong({ ...own, creditDate: '2099-01-01' })).toBe('DATES_INVALID');
    const outsider = await f.user('fin-lem', ['FINANCE'], ['LEM']);
    expect((await note(own, outsider)).status).toBe(403);
    expect((await note(own, as.sela)).status).toBe(403);
    const id = await noted(own);
    expect((await http(outsider, 'get', `credit-notes/${id}`)).status).toBe(404);
    expect((await get('credit-notes', outsider)).total).toBe(0);
    await ok(f.approve(id, fini));
    const { version } = await noteOf(id);
    expect(
      (await http(outsider, 'post', `credit-notes/${id}/cancel`, { version, reason: 'x' })).status,
    ).toBe(403);
    expect((await noteOf(id, as.sela)).commands).toEqual([]);
    const other = await i.invoice('DELIVERY', [await i.delivered('10')]);
    await ok(i.cancel(other));
    expect(await wrong({ invoiceId: other, amount: '1' })).toBe('WRONG_STATUS');
  });
});

describe('retur berlot', () => {
  it('lotnya baru, ditahan, dan menunggu QC sebelum dikreditkan', async () => {
    await f.query('update mdm.item set lot_control = true where id = $1', [item.BOX]);
    await f.receive('BOX', '200', '300', { lotNo: 'B-1', locationId: f.loc['PRT-FG'] });
    const order = await s.confirmedOrder('100');
    await f.receive('BOX', '20', '300', { lotNo: 'B-2', locationId: f.loc['PRT-FG'] });
    const stockOf = (lotNo: string) =>
      f.number(
        `select b.id::text as n from inventory.stock_balance b
           join inventory.item_lot l on l.id = b.lot_id where l.lot_no = $1`,
        [lotNo],
      );
    const [first, second] = [await stockOf('B-1'), await stockOf('B-2')];
    // Dua baris dari lot yang sama, dan satu dari lot lain.
    const lines = [
      ['30', first],
      ['50', first],
      ['20', second],
    ].map(([qty, balanceId]) => ({ orderLineId: order.line, balanceId, qty }));
    delivery = await make(
      'deliveries',
      { orderId: order.id, vehicle: null, notes: null, lines },
      users.gudang,
    );
    await ok(command(`deliveries/${delivery}`, 'ship', { shipDate: DAY }, users.gudang));
    const shipped = (await get(`deliveries/${delivery}`)).lines;
    await ok(
      command(`deliveries/${delivery}`, 'confirm', {
        receivedDate: DAY,
        receiverName: 'P',
        notes: null,
        lines: shipped.map((row: { id: string; qty: string }) => ({
          id: row.id,
          qtyAccepted: row.qty,
        })),
      }),
    );
    // Lot asalnya boleh sudah ditahan QC.
    await f.query(`update inventory.item_lot set quality_status = 'HOLD' where lot_no = 'B-1'`);
    const id = await returned('0', {
      lines: [
        { deliveryLineId: shipped[1].id, qty: '50' },
        { deliveryLineId: shipped[2].id, qty: '20' },
      ],
    });
    const row = await detail(id);
    expect(row).toMatchObject({
      inspected: false,
      canCredit: false,
      lines: [
        { lot: { docNo: `B-1-${row.returnNo}` }, qualityStatus: 'HOLD' },
        { lot: { docNo: `B-2-${row.returnNo}` } },
      ],
    });
    expect(await balanceOf('HPP')).toBe('9000');
    await f.expectReconciled();
    await i.invoice('DELIVERY', [delivery]);
    expect((await note({ returnId: id })).body.message).toMatch(/belum diputuskan QC/);
    // Semua lotnya harus sudah diputuskan.
    await decide(id);
    expect((await detail(id)).inspected).toBe(false);
    await decide(id, 'PASS', 1);
    expect(await detail(id)).toMatchObject({ inspected: true, canCredit: true });
    await ok(f.approve(await noted({ returnId: id }), fini));
    expect(await i.receivables()).toEqual([12000, 12000]);
  });
});
