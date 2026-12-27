import { beforeEach, describe, expect, it } from 'vitest';
import { selling } from './support/sales.ts';
import { DAY, stockFixture } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const s = selling(f);
const { http, item, loc, dept, other, users } = f;
const { as, get, make, command, ok, jobBody, approveJob } = s;

let spv: SignedInUser;
let proc: SignedInUser;
let opan: SignedInUser;
let job: string;

const wip = () =>
  f.number(
    `select coalesce(sum(l.debit - l.credit), 0)::float8::text as n
       from finance.journal_line l join finance.account a on a.id = l.account_id
      where a.code = 'WIP' and l.job_id = $1`,
    [job],
  );
const grir = () =>
  f.number(
    `select coalesce(sum(l.credit - l.debit), 0)::float8::text as n
       from finance.journal_line l join finance.account a on a.id = l.account_id
      where a.code = 'GRIR'`,
  );
const requisitionBody = (jobId: string | null, lines: [string, string][]) => ({
  departmentId: dept.PRT,
  warehouseId: other['WH-PRT'],
  needDate: '2099-01-01',
  purpose: 'Laminasi',
  jobId,
  lines: lines.map(([code, qty]) => ({ itemId: item[code], qty, estPrice: '25', notes: null })),
});

/** PO yang disetujui untuk baris-baris ini, dengan harga 25 per satuan. */
const order = async (lines: [string, string][]) => {
  const pr = await make('purchase-requisitions', requisitionBody(job, lines), as.ppic);
  await ok(command(`purchase-requisitions/${pr}`, 'submit', {}, as.ppic));
  await ok(f.approve(pr, spv));
  const detail = await get(`purchase-requisitions/${pr}`, proc);
  const id = await make(
    'purchase-orders',
    {
      vendorId: other.vendor,
      paymentTermId: other.term,
      expectedDate: '2099-01-01',
      vendorReason: 'Langganan',
      notes: null,
      lines: detail.lines.map((line: { id: string; qty: string }) => ({
        requisitionLineId: line.id,
        qty: line.qty,
        unitPrice: '25',
      })),
    },
    proc,
  );
  await ok(command(`purchase-orders/${id}`, 'submit', {}, proc));
  await ok(f.approve(id, users.fina));
  return id;
};
const orderOf = (id: string, user = as.mgr) => get(`purchase-orders/${id}`, user);
const serve = async (id: string, qty: string, more: object = {}, user = as.mgr) => {
  const { version, lines } = await orderOf(id, proc);
  return http(user, 'post', 'service-receipts', {
    orderId: id,
    version,
    orderLineId: lines[0].id,
    receiptDate: DAY,
    reference: 'BAST-1',
    qty,
    ...more,
  });
};
const cancel = async (id: string, receiptId: string, user = as.mgr) =>
  http(user, 'post', `service-receipts/${receiptId}/cancel`, {
    version: (await orderOf(id, proc)).version,
    reason: 'Salah qty',
  });

beforeEach(async () => {
  spv = await f.user('supri', ['DEPT_SUPERVISOR'], ['PRT']);
  proc = await f.user('proc', ['PROCUREMENT'], ['PRT']);
  opan = await f.user('opan', ['PRODUCTION_OPERATOR'], ['PRT']);
  await f.join(spv, 'PRT');
  await f.join(as.ppic, 'PRT');
  await s.boxRecipes();
  job = await make('jobs', jobBody({ itemId: item.BOX }), as.ppic);
  await approveJob(job);
});

describe('jasa vendor untuk Job', () => {
  it('dari PR sampai menjadi biaya Job, sebagian lalu penuh', async () => {
    const id = await order([['JASA', '10000']]);
    expect(await orderOf(id)).toMatchObject({
      commands: ['receive-service'],
      amount: null,
      lines: [{ service: true }],
    });
    // Gudang tidak menerima jasa.
    expect((await orderOf(id, users.gudang)).commands).toEqual([]);

    const { body } = await serve(id, '4000');
    expect(body).toMatchObject({ docNo: expect.stringMatching(/^SR-PRT-\d{4}-0001$/) });
    expect(await wip()).toBe('100000');
    expect(await grir()).toBe('100000');
    expect((await get(`jobs/${job}`)).status).toBe('IN_PROGRESS');
    expect(await orderOf(id)).toMatchObject({
      status: 'APPROVED',
      lines: [{ qtyReceived: '4000' }],
      serviceReceipts: [{ id: body.id, qty: '4000', cancelled: false, job: { id: job } }],
    });
    expect((await serve(id, '6000.1')).body.code).toBe('RECEIPT_EXCEEDS');
    await serve(id, '6000').then(({ status }) => expect(status).toBe(201));
    expect(await wip()).toBe('250000');
    expect((await orderOf(id)).status).toBe('RECEIVED');
    expect((await get(`jobs/${job}/production`, as.mgr)).services).toMatchObject([
      { qty: '6000', vendor: 'Vendor', order: { id } },
      { qty: '4000' },
    ]);
    expect((await serve(id, '1')).body.code).toBe('WRONG_STATUS');

    await ok(cancel(id, body.id));
    expect(await wip()).toBe('150000');
    expect(await grir()).toBe('150000');
    expect(await orderOf(id)).toMatchObject({
      status: 'APPROVED',
      lines: [{ qtyReceived: '6000' }],
    });
    expect((await cancel(id, body.id)).body.code).toBe('WRONG_STATUS');
  });

  it('jasa tanpa Job ditolak, dan barang stok tetap lewat gudang', async () => {
    const send = (jobId: string | null) =>
      http(as.ppic, 'post', 'purchase-requisitions', requisitionBody(jobId, [['JASA', '1']]));
    expect((await send(null)).body.code).toBe('ITEM_NOT_STOCKABLE');
    const id = await order([
      ['TINTA', '10'],
      ['JASA', '10'],
    ]);
    const { lines, version } = await orderOf(id);
    expect((await orderOf(id, users.gudang)).commands).toEqual(['receive']);
    const goods = lines.find((line: { service: boolean }) => !line.service).id;
    const service = lines.find((line: { service: boolean }) => line.service).id;
    expect((await serve(id, '1', { orderLineId: goods })).body.code).toBe('NOT_SERVICE');
    const { body } = await http(users.gudang, 'post', 'goods-receipts', {
      orderId: id,
      version,
      receiptDate: DAY,
      deliveryNote: 'SJ-1',
      lines: [
        { orderLineId: service, qty: '1', locationId: loc['PRT-RM'], binId: null, lotNo: null },
      ],
    });
    expect(body.code).toBe('SERVICE_LINE');
    expect((await serve(id, '1', { orderLineId: goods, receiptDate: '2099-01-01' })).status).toBe(
      400,
    );
    expect(
      (await serve(id, '1', { orderLineId: service, receiptDate: '2099-01-01' })).body.code,
    ).toBe('DATE_IN_FUTURE');
  });

  it('masih bisa menyusul setelah Job selesai, tetapi tidak setelah ditutup', async () => {
    const id = await order([['JASA', '10']]);
    await f.query(`update production.job set status = 'COMPLETED' where id = $1`, [job]);
    const first = await serve(id, '4');
    expect(first.status).toBe(201);
    expect((await get(`jobs/${job}`)).status).toBe('COMPLETED');
    await f.query(`update production.job set status = 'CLOSED' where id = $1`, [job]);
    expect((await serve(id, '1')).body.code).toBe('WRONG_STATUS');
    expect((await cancel(id, first.body.id)).body.code).toBe('WRONG_STATUS');
  });

  it('harga baris yang jasanya sudah diterima tidak bisa diubah, dan BU lain ditolak', async () => {
    const id = await order([['JASA', '10']]);
    const lem = await f.user('lemmgr', ['PRODUCTION_MANAGER'], ['LEM']);
    expect((await serve(id, '1', {}, lem)).status).toBe(403);
    await serve(id, '1');
    await ok(command(`purchase-orders/${id}`, 'amend', { reason: 'Harga' }, proc));
    const before = await orderOf(id, proc);
    const change = (unitPrice: string) =>
      http(proc, 'put', `purchase-orders/${id}`, {
        vendorId: other.vendor,
        paymentTermId: other.term,
        expectedDate: '2099-01-01',
        vendorReason: 'Langganan',
        notes: null,
        version: before.version,
        lines: [{ requisitionLineId: before.lines[0].requisitionLineId, qty: '10', unitPrice }],
      });
    expect((await change('30')).body.code).toBe('LINE_RECEIVED');
    expect((await change('25')).status).toBe(204);
  });
});

describe('material di vendor', () => {
  it('dipindah ke lokasi vendor, tetap stok kita, lalu dipakai dari sana', async () => {
    const place = (code: string, warehouse: string) =>
      f.insert('mdm.location', {
        code,
        name: code,
        warehouse_id: other[warehouse],
        type: 'SUBCON',
      });
    const vendor = await place('PRT-SUBKON', 'WH-PRT');
    const elsewhere = await place('LEM-SUBKON', 'WH-LEM');
    // Stok bebas di vendor tidak pernah dipesan.
    await f.receive('TINTA', '3', '1000', { locationId: vendor });
    await f.receive('TINTA', '10', '1000');
    const mats = () => get(`jobs/${job}/materials`, users.gudang);
    const act = async (name: string, body: object = {}, user = users.gudang) =>
      http(user, 'post', `jobs/${job}/materials/${name}`, {
        version: (await mats()).version,
        ...body,
      });
    const lines = async (qty = '10') =>
      (await mats()).held.map((row: { balanceId: string }) => ({ balanceId: row.balanceId, qty }));
    await ok(act('reserve'));
    expect((await mats()).held).toMatchObject([{ qty: '10', staged: false }]);
    for (const toLocationId of [elsewhere, loc['PRT-FG']]) {
      expect((await act('stage', { lines: await lines(), toLocationId })).body.code).toBe(
        'PLACE_UNKNOWN',
      );
    }
    await ok(act('stage', { lines: await lines(), toLocationId: vendor }));
    expect((await mats()).held).toMatchObject([
      { qty: '10', staged: true, location: { code: 'PRT-SUBKON' } },
    ]);
    // Barang di vendor belum kembali, jadi Job-nya tidak bisa dibatalkan.
    expect((await command(`jobs/${job}`, 'cancel', { reason: 'Batal' }, as.ppic)).body.code).toBe(
      'WRONG_STATUS',
    );
    await ok(act('issue', { lines: await lines('6') }, opan));
    expect(await wip()).toBe('6000');
    expect((await command(`jobs/${job}`, 'complete', {}, as.mgr)).body.message).toContain('vendor');
    await ok(
      act('unstage', { lines: await lines('4'), toLocationId: loc['PRT-RM'], toBinId: null }),
    );
    expect(await f.onHand('TINTA', 'PRT-RM')).toBe('4');
    await f.expectReconciled();
  });
});
