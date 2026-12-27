import { setTimeout as sleep } from 'node:timers/promises';
import { beforeEach, describe, expect, it } from 'vitest';
import { billing } from './support/billing.ts';
import { purchasing } from './support/purchasing.ts';
import { DAY, stockFixture } from './support/stock-fixture.ts';

const f = stockFixture();
const p = purchasing(f);
const b = billing(f);
const { http, users, loc, bu, balanceOf } = f;
const { ok, make, requisition, orderBody, approveOrder } = p;
const { tax, unbilled, body, create, detail, act, accrued } = b;

/** Barang yang sudah diterima dari PO; hasilnya id baris penerimaannya. */
const received = async (code: string, qty: string, unitPrice = '100', got = qty) => {
  const pr = await requisition([[code, qty]]);
  const line = { requisitionLineId: pr.line(code), qty, unitPrice };
  const order = await make('purchase-orders', orderBody([line]));
  await approveOrder(order);
  const { version, lines } = await p.get(`purchase-orders/${order}`);
  const place = { locationId: loc['PRT-RM'], binId: null, lotNo: null };
  const receipt = await make(
    'goods-receipts',
    {
      orderId: order,
      version,
      receiptDate: DAY,
      deliveryNote: 'SJ-1',
      lines: [{ orderLineId: lines[0].id, qty: got, ...place }],
    },
    users.gudang,
  );
  const { lines: made } = await p.get(`goods-receipts/${receipt}`);
  return { receipt, id: made[0].id as string };
};
const giveBack = async (receipt: string, qty: string) => {
  const { lines, orderVersion: version } = await p.get(`goods-receipts/${receipt}`);
  return http(users.gudang, 'post', `goods-receipts/${receipt}/return`, {
    version,
    lineId: lines[0].id,
    qty,
    reason: 'Rusak',
  });
};
const invoice = async (receiptId: string, qty: string, unitPrice: string, more: object = {}) => {
  const response = await create(body([{ receiptId, qty, unitPrice }], more));
  expect(response.body).toMatchObject({ id: expect.any(String) });
  return response.body.id as string;
};
const settled = async (...codes: string[]) =>
  Promise.all(codes.map(async (code) => Number(await balanceOf(code))));

describe('faktur vendor atas penerimaan', () => {
  it('yang cocok langsung menjadi utang dan menghapus penerimaan belum ditagih', async () => {
    const { id: receiptId } = await received('TINTA', '10');
    expect(await unbilled()).toMatchObject([{ id: receiptId, qty: '10', amount: '1000.00' }]);
    const id = await invoice(receiptId, '4', '100', { vatRateId: tax.PPN11 });
    expect(await detail(id)).toMatchObject({
      status: 'DRAFT',
      kind: 'ORDER',
      netAmount: '400.00',
      vat: { pct: '11', amount: '44.00' },
      totalAmount: '444.00',
      lines: [{ qty: '4', openQty: '10', orderPrice: '100', variance: '0.00' }],
      commands: ['update', 'submit', 'cancel'],
    });
    await ok(act(id, 'submit'));
    expect(await detail(id)).toMatchObject({
      status: 'POSTED',
      journal: { docNo: expect.stringMatching(/^JV-PRT-/) },
      approvals: [],
      commands: ['cancel'],
    });
    expect(await settled('GRIR', 'AKUN-PPN11', 'UTANG')).toEqual([-600, 44, -444]);
    expect(await accrued()).toEqual([600, 600]);
    expect(await unbilled()).toMatchObject([{ qty: '6', amount: '600.00' }]);

    await ok(act(await invoice(receiptId, '6', '100', { vendorInvoiceNo: '2' }), 'submit'));
    expect(await accrued()).toEqual([0, 0]);
    expect(await unbilled()).toEqual([]);
    await f.expectReconciled();
  });

  it('selisih harga menunggu Finance lain, lalu dibagi ke stok dan beban', async () => {
    const { id: receiptId } = await received('TINTA', '10');
    await f.post([
      { txnType: 'ISSUE', itemId: f.item.TINTA!, qty: '4', locationId: loc['PRT-RM']! },
    ]);
    const id = await invoice(receiptId, '10', '110');
    expect((await detail(id)).lines[0].variance).toBe('100.00');
    await ok(act(id, 'submit'));
    expect(await detail(id)).toMatchObject({ status: 'SUBMITTED', commands: ['withdraw'] });
    expect((await b.get(`vendor-invoices/${id}`, b.as.fini)).commands).toEqual([]);
    expect(await settled('UTANG')).toEqual([0]);
    // Yang mengajukan tidak bisa memutuskan sendiri.
    expect((await f.approve(id, users.fina)).status).not.toBe(204);
    await ok(f.approve(id, b.as.fini));
    expect(await settled('GRIR', 'UTANG', 'SELISIH', 'PERSEDIAAN')).toEqual([0, -1100, 40, 660]);
    expect((await detail(id)).lines[0].variance).toBe('100.00');
    expect(await accrued()).toEqual([0, 0]);
    await f.expectReconciled();

    // Dibatalkan setelah sebagian stoknya keluar lagi: yang tersisa saja yang dikoreksi.
    await f.post([
      { txnType: 'ISSUE', itemId: f.item.TINTA!, qty: '3', locationId: loc['PRT-RM']! },
    ]);
    await ok(act(id, 'cancel', { reason: 'Salah vendor' }));
    expect(await settled('GRIR', 'UTANG', 'SELISIH', 'PERSEDIAAN')).toEqual([-1000, 0, -30, 300]);
    expect(await accrued()).toEqual([1000, 1000]);
    await f.expectReconciled();
    expect((await act(id, 'cancel', { reason: 'Lagi' })).body.code).toBe('WRONG_STATUS');
  });

  it('harga yang lebih murah dari PO juga perlu keputusan', async () => {
    const { id: receiptId } = await received('TINTA', '10');
    const id = await invoice(receiptId, '10', '90');
    await ok(act(id, 'submit'));
    expect((await detail(id)).status).toBe('SUBMITTED');
  });

  it('dua baris item yang sama tidak menghitung stok yang sama dua kali', async () => {
    const one = await received('TINTA', '10');
    const two = await received('TINTA', '10');
    await f.post([
      { txnType: 'ISSUE', itemId: f.item.TINTA!, qty: '15', locationId: loc['PRT-RM']! },
    ]);
    const response = await create(
      body([
        { receiptId: one.id, qty: '10', unitPrice: '90' },
        { receiptId: two.id, qty: '10', unitPrice: '110' },
      ]),
    );
    const { id } = response.body;
    await ok(act(id, 'submit'));
    await ok(f.approve(id, b.as.fini));
    // Baris pertama memakai kelima stok yang tersisa: -50 ke stok, -50 dan +100 ke beban.
    expect(await settled('PERSEDIAAN', 'SELISIH', 'UTANG')).toEqual([450, 50, -2000]);
    await f.expectReconciled();
  });

  it('selisih di atas Rp50 juta juga diputuskan Direktur', async () => {
    const { id: receiptId } = await received('TINTA', '10', '1');
    const id = await invoice(receiptId, '10', '5000001.1');
    await ok(act(id, 'submit'));
    await ok(f.approve(id, b.as.fini));
    expect((await detail(id)).status).toBe('SUBMITTED');
    await ok(f.approve(id, p.as.dira));
    expect((await detail(id)).status).toBe('POSTED');
  });

  it('qty yang belum diterima ditahan, juga bila sedang diajukan di faktur lain', async () => {
    const { id: receiptId } = await received('TINTA', '10', '100', '6');
    const over = await invoice(receiptId, '10', '100');
    expect((await act(over, 'submit')).body).toMatchObject({
      code: 'QTY_EXCEEDS_RECEIPT',
      message: expect.stringContaining('difaktur 6'),
    });
    const waiting = await invoice(receiptId, '5', '120', { vendorInvoiceNo: '2' });
    await ok(act(waiting, 'submit'));
    const more = await invoice(receiptId, '2', '100', { vendorInvoiceNo: '3' });
    expect((await act(more, 'submit')).body.code).toBe('QTY_EXCEEDS_RECEIPT');
    expect(await unbilled()).toMatchObject([{ qty: '1' }]);
    await ok(http(users.fina, 'post', `vendor-invoices/${waiting}/withdraw`));
    await ok(act(more, 'submit'));
  });

  it('yang sudah atau sedang difaktur tidak bisa diretur ke vendor', async () => {
    const { id: receiptId, receipt } = await received('TINTA', '10');
    const id = await invoice(receiptId, '6', '120');
    await ok(act(id, 'submit'));
    expect((await giveBack(receipt, '5')).body.code).toBe('ALREADY_BILLED');
    await ok(f.approve(id, b.as.fini));
    expect((await giveBack(receipt, '5')).body.code).toBe('ALREADY_BILLED');
    await ok(giveBack(receipt, '4'));
    expect(await accrued()).toEqual([0, 0]);
  });

  it('retur setelah draft membuat fakturnya tertahan', async () => {
    const { id: receiptId, receipt } = await received('TINTA', '10');
    const id = await invoice(receiptId, '10', '100');
    await ok(giveBack(receipt, '1'));
    expect((await act(id, 'submit')).body.code).toBe('QTY_EXCEEDS_RECEIPT');
  });

  it('beda pembulatan tidak perlu keputusan', async () => {
    const { id: receiptId } = await received('TINTA', '3', '33.333333');
    const ids = [];
    for (const no of ['1', '2', '3']) {
      const id = await invoice(receiptId, '1', '33.33', { vendorInvoiceNo: no });
      await ok(act(id, 'submit'));
      ids.push((await detail(id)).status);
    }
    expect(ids).toEqual(['POSTED', 'POSTED', 'POSTED']);
    expect(await accrued()).toEqual([0, 0]);
    expect(await settled('UTANG')).toEqual([-99.99]);
  });

  it('nomor faktur yang sama dari satu vendor ditolak', async () => {
    const { id: receiptId } = await received('TINTA', '10');
    const line = [{ receiptId, qty: '1', unitPrice: '100' }];
    const id = await invoice(receiptId, '1', '100', { vendorInvoiceNo: 'INV 7' });
    const same = await create(body(line, { vendorInvoiceNo: 'inv7' }));
    expect(same.body.code).toBe('INVOICE_DUPLICATE');
    // Nomor dokumen ditahan, jadi keduanya sudah lewat pemeriksaan sebelum salah satu selesai.
    await f.query('begin');
    await f.query('select 1 from core.doc_sequence for update');
    const sent = ['X-1', 'x-1'].map((vendorInvoiceNo) =>
      create(body(line, { vendorInvoiceNo })).then((response) => response.status),
    );
    await sleep(700);
    await f.query('commit');
    expect((await Promise.all(sent)).sort()).toEqual([201, 409]);
    await ok(act(id, 'cancel', { reason: 'Salah' }));
    expect((await create(body(line, { vendorInvoiceNo: 'inv7' }))).status).toBe(201);
  });

  it('isi dan haknya diperiksa', async () => {
    const { id: receiptId } = await received('TINTA', '10');
    const line = { receiptId, qty: '1', unitPrice: '100' };
    const code = async (lines: object[], more: object = {}) =>
      (await create(body(lines as never, more))).body.code;
    expect(await code([])).toBe('LINES_REQUIRED');
    expect(await code([line, line])).toBe('LINE_DUPLICATE');
    expect(await code([line], { businessUnitId: bu.LEM })).toBe('RECEIPT_UNKNOWN');
    expect(await code([line], { invoiceDate: '2099-01-01' })).toBe('DATES_INVALID');
    expect(await code([line], { postingDate: '2099-01-01' })).toBe('DATES_INVALID');
    expect(await code([line], { vatRateId: tax.PPH23 })).toBe('TAX_RATE_INVALID');
    expect(await code([line], { vatAmount: '10' })).toBe('TAX_RATE_REQUIRED');
    expect(await code([line], { vatRateId: tax.PPN11, vatAmount: '112' })).toBe('TAX_MISMATCH');
    expect(await code([line], { withholdingRateId: tax.PPH23 })).toBe('TAX_NOT_APPLICABLE');
    const id = await invoice(receiptId, '1', '100', { vatRateId: tax.PPN11, vatAmount: '10' });
    expect((await detail(id)).totalAmount).toBe('110.00');
    const other = await f.user('finlem', ['FINANCE'], ['LEM']);
    expect((await create(body([line]), other)).status).toBe(403);
    await http(other, 'get', `vendor-invoices/${id}`).expect(404);
    expect((await http(other, 'post', `vendor-invoices/${id}/submit`, { version: 1 })).status).toBe(
      403,
    );
    expect((await b.get('unbilled-receipts', other)).length).toBe(0);
    expect((await b.get('vendor-invoices', other)).total).toBe(0);
  });
});

describe('faktur tanpa PO', () => {
  let rent: string;
  beforeEach(async () => {
    rent = await f.insert('finance.account', { code: 'SEWA', name: 'Sewa', type: 'EXPENSE' });
  });
  const general = (accountId: string, unitPrice = '1000000') =>
    body([], {
      vatRateId: tax.PPN11,
      withholdingRateId: tax.PPH23,
      expenses: [{ accountId, departmentId: f.dept.PRT, description: 'Sewa', qty: '1', unitPrice }],
    });

  it('selalu disetujui Finance lain, dengan PPh yang dipotong', async () => {
    expect((await create(general(f.account.UTANG!))).body.code).toBe('ACCOUNT_NOT_EXPENSE');
    const { id } = (await create(general(rent))).body;
    await ok(act(id, 'submit'));
    expect((await detail(id)).status).toBe('SUBMITTED');
    await ok(f.approve(id, b.as.fini));
    expect(await settled('SEWA', 'AKUN-PPN11', 'AKUN-PPH23', 'UTANG')).toEqual([
      1000000, 110000, -20000, -1090000,
    ]);
    await ok(act(id, 'cancel', { reason: 'Batal' }));
    expect(await settled('SEWA', 'AKUN-PPN11', 'AKUN-PPH23', 'UTANG')).toEqual([0, 0, 0, 0]);
  });

  it('di atas Rp50 juta juga disetujui Direktur, dan yang ditolak bisa diperbaiki', async () => {
    const { id } = (await create(general(rent, '50000001'))).body;
    await ok(act(id, 'submit'));
    await ok(f.approve(id, b.as.fini));
    expect((await detail(id)).status).toBe('SUBMITTED');
    const { body: inbox } = await http(p.as.dira, 'get', 'approvals/inbox');
    await ok(
      http(p.as.dira, 'post', `approvals/steps/${inbox[0].stepId}/reject`, { reason: 'Mahal' }),
    );
    const { version } = await detail(id);
    const { id: receiptId } = await received('TINTA', '1');
    const swapped = body([{ receiptId, qty: '1', unitPrice: '1' }]);
    const save = (content: object) =>
      http(users.fina, 'put', `vendor-invoices/${id}`, { ...content, version });
    expect((await save(swapped)).body.code).toBe('KIND_FIXED');
    await ok(save(general(rent, '40000000')));
    expect(await detail(id)).toMatchObject({ status: 'REJECTED', netAmount: '40000000.00' });
  });
});
