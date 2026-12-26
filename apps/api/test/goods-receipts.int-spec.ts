import { beforeEach, describe, expect, it } from 'vitest';
import { purchasing } from './support/purchasing.ts';
import { DAY, stockFixture } from './support/stock-fixture.ts';

const f = stockFixture();
const p = purchasing(f);
const { http, item, users, loc, other } = f;
const { as, get, make, command, ok, requisition, orderBody, approveOrder, commitments } = p;

/** PO yang disetujui untuk satu item, beserta PR dan baris PO-nya. */
const ordered = async (code: string, qty: string, unitPrice = '100') => {
  const pr = await requisition([[code, qty]]);
  const line = { requisitionLineId: pr.line(code), qty, unitPrice };
  const id = await make('purchase-orders', orderBody([line]));
  await approveOrder(id);
  return { id, pr, line, lineId: (await get(`purchase-orders/${id}`)).lines[0].id as string };
};
type Order = Awaited<ReturnType<typeof ordered>>;

const receive = async (order: Order, qty: string, more: object = {}, user = users.gudang) =>
  http(user, 'post', 'goods-receipts', {
    orderId: order.id,
    version: (await get(`purchase-orders/${order.id}`)).version,
    receiptDate: DAY,
    deliveryNote: 'SJ-1',
    lines: [
      {
        orderLineId: order.lineId,
        qty,
        locationId: loc['PRT-RM'],
        binId: null,
        lotNo: null,
        ...more,
      },
    ],
  });
const received = async (...args: Parameters<typeof receive>): Promise<string> => {
  const { body } = await receive(...args);
  expect(body).toMatchObject({ id: expect.any(String) });
  return body.id;
};
const giveBack = async (id: string, qty: string, user = users.gudang) => {
  const { lines, orderVersion: version } = await get(`goods-receipts/${id}`);
  return http(user, 'post', `goods-receipts/${id}/return`, {
    version,
    lineId: lines[0].id,
    qty,
    reason: 'Rusak',
  });
};
const statusOf = async (order: Order) => (await get(`purchase-orders/${order.id}`)).status;
const balanceOf = (code: string) =>
  f.number(
    `select coalesce(sum(debit - credit), 0)::float8::text as n from finance.journal_line
      where account_id = $1`,
    [f.account[code]],
  );
const save = async ({ id }: Order, body: object) =>
  (
    await http(as.proc, 'put', `purchase-orders/${id}`, {
      ...body,
      version: (await get(`purchase-orders/${id}`)).version,
    })
  ).body.code;

describe('penerimaan barang', () => {
  it('PR sampai GR bertahap: stok, jurnal, dan commitment selalu cocok', async () => {
    const order = await ordered('TINTA', '10', '100.5');
    expect(await commitments()).toEqual([0, 1005]);
    const first = await received(order, '4');
    expect(await get(`goods-receipts/${first}`)).toMatchObject({
      grNo: expect.stringMatching(/^GR-PRT-\d{4}-0001$/),
      order: { id: order.id },
      lines: [{ qty: '4', qtyReturned: '0', value: '402' }],
      returnable: false,
    });
    expect(await f.onHand('TINTA', 'PRT-RM')).toBe('4');
    expect([await balanceOf('PERSEDIAAN'), await balanceOf('GRIR')]).toEqual(['402', '-402']);
    expect(await commitments()).toEqual([0, 603]);
    expect(await get(`purchase-orders/${order.id}`)).toMatchObject({
      status: 'APPROVED',
      lines: [{ qtyReceived: '4' }],
      receipts: [{ id: first, deliveryNote: 'SJ-1', receiptDate: DAY }],
      commands: ['amend', 'close'],
    });

    expect((await receive(order, '6.000001')).body.code).toBe('RECEIPT_EXCEEDS');
    await received(order, '6');
    expect(await statusOf(order)).toBe('RECEIVED');
    expect(await commitments()).toEqual([0, 0]);
    expect((await receive(order, '1')).body.code).toBe('WRONG_STATUS');
    await f.expectReconciled();
  });

  it('kelebihan kiriman diterima sampai batas toleransi kategori itemnya', async () => {
    await f.query(`update mdm.item_category set over_receipt_pct = 5 where id = $1`, [other.plain]);
    const order = await ordered('TINTA', '10');
    expect((await receive(order, '10.51')).body.code).toBe('RECEIPT_EXCEEDS');
    await received(order, '10.5');
    expect(await statusOf(order)).toBe('RECEIVED');
    expect(await commitments()).toEqual([0, 0]);
    await f.expectReconciled();
  });

  it('dua penerimaan bersamaan dari layar yang sama hanya tercatat sekali', async () => {
    const order = await ordered('TINTA', '10');
    const { version } = await get(`purchase-orders/${order.id}`);
    const body = {
      orderId: order.id,
      version,
      receiptDate: DAY,
      deliveryNote: 'SJ',
      lines: [
        {
          orderLineId: order.lineId,
          qty: '5',
          locationId: loc['PRT-RM'],
          binId: null,
          lotNo: null,
        },
      ],
    };
    const results = await Promise.all(
      [1, 2].map(() => http(users.gudang, 'post', 'goods-receipts', body)),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(await f.onHand('TINTA', 'PRT-RM')).toBe('5');
  });

  it('item wajib QC masuk sebagai lot karantina, dan satu baris bisa dibagi beberapa lot', async () => {
    const order = await ordered('KERTAS', '10');
    expect((await receive(order, '10')).body.code).toBe('LOT_REQUIRED');
    const lot = (lotNo: string, qty: string) => ({
      orderLineId: order.lineId,
      qty,
      locationId: loc['PRT-RM'],
      binId: null,
      lotNo,
    });
    const send = async (...lines: object[]) =>
      http(users.gudang, 'post', 'goods-receipts', {
        orderId: order.id,
        version: (await get(`purchase-orders/${order.id}`)).version,
        receiptDate: DAY,
        deliveryNote: 'SJ',
        lines,
      });
    expect((await send(lot('L-1', '6'), lot('L-2', '5'))).body.code).toBe('RECEIPT_EXCEEDS');
    const { body } = await send(lot('L-1', '6'), lot('L-2', '4'));
    expect((await get(`goods-receipts/${body.id}`)).lines).toMatchObject([
      { qty: '6', lot: { lotNo: 'L-1', qualityStatus: 'QUARANTINE' } },
      { qty: '4', lot: { lotNo: 'L-2', qualityStatus: 'QUARANTINE' } },
    ]);
    expect(await statusOf(order)).toBe('RECEIVED');
  });

  it('retur membalik nilai aslinya dan membuka PO untuk barang pengganti', async () => {
    const order = await ordered('TINTA', '10');
    const id = await received(order, '10');
    // Rata-rata berubah setelahnya; retur tetap memakai harga penerimaannya.
    await f.receive('TINTA', '10', '300');
    expect((await giveBack(id, '10.1')).body.code).toBe('REVERSAL_EXCEEDS');
    await ok(giveBack(id, '3'));
    expect(await get(`goods-receipts/${id}`)).toMatchObject({ lines: [{ qtyReturned: '3' }] });
    expect(await balanceOf('GRIR')).toBe('-3700');
    expect(await statusOf(order)).toBe('APPROVED');
    expect(await commitments()).toEqual([0, 300]);
    expect((await giveBack(id, '8')).body.code).toBe('REVERSAL_EXCEEDS');
    await received(order, '3');
    expect(await statusOf(order)).toBe('RECEIVED');
    await f.expectReconciled();
  });

  it('sisa PO yang ditutup kembali ke PR, juga yang diretur setelahnya', async () => {
    const order = await ordered('TINTA', '10');
    const cancel = () => command(`purchase-orders/${order.id}`, 'cancel', { reason: 'x' });
    const close = () => command(`purchase-orders/${order.id}`, 'close', { reason: 'Vendor habis' });
    expect((await close()).body.code).toBe('WRONG_STATUS');
    const id = await received(order, '4');
    expect((await cancel()).body.code).toBe('WRONG_STATUS');
    await ok(close());
    expect(await get(`purchase-requisitions/${order.pr.id}`)).toMatchObject({
      status: 'APPROVED',
      lines: [{ qtyOrdered: '4' }],
    });
    // PR memakai harga perkiraan 1.000, PO 100.
    expect(await commitments()).toEqual([6000, 0]);
    await ok(giveBack(id, '1'));
    expect(await statusOf(order)).toBe('CLOSED');
    expect(await commitments()).toEqual([7000, 0]);
  });

  it('PO bisa dibatalkan setelah semua barangnya diretur', async () => {
    const order = await ordered('TINTA', '10');
    const id = await received(order, '4');
    await ok(giveBack(id, '4'));
    expect((await get(`purchase-orders/${order.id}`)).commands).toEqual(['amend', 'cancel']);
    await ok(command(`purchase-orders/${order.id}`, 'cancel', { reason: 'Mutu jelek' }));
    expect(await commitments()).toEqual([10000, 0]);
    await f.expectReconciled();
  });

  it('perubahan PO mempertahankan yang sudah diterima, dan tidak bisa menerima selama diubah', async () => {
    const order = await ordered('TINTA', '10');
    await received(order, '4');
    await ok(command(`purchase-orders/${order.id}`, 'amend', { reason: 'Kurangi' }));
    expect((await receive(order, '1')).body.code).toBe('WRONG_STATUS');
    const close = await command(`purchase-orders/${order.id}`, 'close', { reason: 'x' });
    expect(close.body.code).toBe('WRONG_STATUS');
    expect(await save(order, orderBody([{ ...order.line, qty: '3' }]))).toBe('LINE_RECEIVED');
    expect(await save(order, orderBody([{ ...order.line, unitPrice: '99' }]))).toBe(
      'LINE_RECEIVED',
    );
    const pr = await requisition([['OLI', '1']]);
    const oil = { requisitionLineId: pr.line('OLI'), qty: '1', unitPrice: '5' };
    expect(await save(order, orderBody([oil]))).toBe('LINE_RECEIVED');
    expect(await save(order, orderBody([{ ...order.line, qty: '4' }]))).toBeUndefined();
    await approveOrder(order.id);
    expect(await statusOf(order)).toBe('RECEIVED');
    expect(await commitments()).toEqual([7000, 0]);
  });

  describe('tempat dan hak akses', () => {
    let order: Order;
    beforeEach(async () => {
      order = await ordered('TINTA', '10');
    });

    it('hanya ke lokasi penyimpanan di gudang penerima', async () => {
      for (const place of ['LEM-RM', 'PRT-WASTE', 'PRT-IN_TRANSIT', 'PRT-DEPT_LOAN']) {
        expect((await receive(order, '1', { locationId: loc[place] })).body.code).toBe(
          'PLACE_UNKNOWN',
        );
      }
      expect((await receive(order, '1', { locationId: loc.BIN })).body.code).toBe('BIN_REQUIRED');
      expect((await receive(order, '1', { orderLineId: item.TINTA })).body.code).toBe(
        'LINE_UNKNOWN',
      );
      await received(order, '1', { locationId: loc.BIN, binId: other.bin });
    });

    it('gudang tidak melihat harga, dan BU lain tidak bisa menerima atau meretur', async () => {
      await ok(command(`purchase-orders/${order.id}`, 'amend', { reason: 'Uji' }));
      await approveOrder(order.id);
      const seen = await get(`purchase-orders/${order.id}`, users.gudang);
      expect(seen).toMatchObject({
        amount: null,
        lines: [{ unitPrice: null, amount: null }],
        revisions: [{ lines: [{ unitPrice: null }] }],
        commands: ['receive'],
      });
      expect((await get('purchase-orders', users.gudang)).items).toMatchObject([{ amount: null }]);

      const id = await received(order, '2');
      expect(await get(`goods-receipts/${id}`, users.gudang)).toMatchObject({
        lines: [{ value: null }],
        returnable: true,
      });
      expect((await get('goods-receipts', users.gudang)).total).toBe(1);
      expect((await get('goods-receipts', users.gudangEng)).total).toBe(0);
      await http(users.gudangEng, 'get', `goods-receipts/${id}`).expect(404);
      expect((await receive(order, '1', {}, users.gudangEng)).body.code).toBe('BU_FORBIDDEN');
      expect((await giveBack(id, '1', users.gudangEng)).body.code).toBe('BU_FORBIDDEN');
    });
  });
});
