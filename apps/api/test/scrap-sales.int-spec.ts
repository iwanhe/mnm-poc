import { beforeEach, describe, expect, it } from 'vitest';
import { selling } from './support/sales.ts';
import { DAY, stockFixture } from './support/stock-fixture.ts';

const f = stockFixture();
const s = selling(f);
const { http, item, loc, users, balanceOf, onHand } = f;
const { get, make, command, ok, approvedPrice, priceLine, orderLine, orderBody } = s;

let line: string;
let stock: string;
let order: string;

const balanceIn = (location: string) =>
  f.number(
    `select id::text as n from inventory.stock_balance where item_id = $1 and location_id = $2`,
    [item.OLI, loc[location]],
  );
const deliver = (qty: string, balanceId = stock, orderLineId = line, orderId = order) =>
  http(users.gudang, 'post', 'deliveries', {
    orderId,
    vehicle: null,
    notes: null,
    lines: [{ orderLineId, balanceId, qty }],
  });
const shipped = async (qty: string): Promise<string> => {
  const { id } = (await deliver(qty)).body;
  await ok(command(`deliveries/${id}`, 'ship', { shipDate: DAY }, users.gudang));
  return id;
};
const weigh = async (id: string, weight: string) => {
  const { lines } = await get(`deliveries/${id}`);
  return command(`deliveries/${id}`, 'confirm', {
    receivedDate: DAY,
    receiverName: 'Pembeli',
    notes: null,
    lines: [{ id: lines[0].id, qtyAccepted: weight }],
  });
};
const adjusted = () =>
  f.number(
    `select coalesce(sum(qty), 0)::float8::text as n from inventory.stock_ledger
      where txn_type in ('COUNT_ADJ_IN', 'COUNT_ADJ_OUT') and reference like 'Selisih timbang%'`,
  );

/** Aval 1.000 KG di lokasi aval, dan SO 1.000 KG seharga 2.500 dengan toleransi 2%. */
beforeEach(async () => {
  await f.post([
    {
      txnType: 'MISC_IN',
      itemId: item.OLI!,
      qty: '1000',
      locationId: loc['PRT-AVAL']!,
      reasonCodeId: f.reason.AVAL!,
      reference: 'BA-1',
    },
  ]);
  stock = await balanceIn('PRT-AVAL');
  // Harga hasil lelang, disetujui Direktur (K-08).
  const price = await approvedPrice('PRICE_LIST', [priceLine('OLI', '2500')], {
    salesType: '104',
  });
  order = await make(
    'sales-orders',
    orderBody('PRICE_LIST', null, [orderLine(price.line, '1000', { overPct: '2' })], {
      salesType: '104',
    }),
  );
  await ok(command(`sales-orders/${order}`, 'confirm'));
  line = (await get(`sales-orders/${order}`)).lines[0].id;
});

describe('penjualan aval', () => {
  it('pendapatannya menurut berat timbang, dan kekurangannya menjadi penyesuaian', async () => {
    expect(await get(`deliveries/deliverable/${order}`, users.gudang)).toMatchObject([
      { balanceId: stock, qtyAvailable: '1000' },
    ]);
    const id = await shipped('1000');
    // Tidak lewat lokasi perjalanan, dan tetap dipesan.
    expect(await onHand('OLI', 'PRT-AVAL')).toBe('1000');
    expect((await deliver('1')).body.code).toBe('STOCK_INSUFFICIENT');
    expect(await get(`deliveries/${id}`)).toMatchObject({ weighed: true });
    await ok(weigh(id, '980.5'));
    expect(await onHand('OLI', 'PRT-AVAL')).toBe('0');
    expect(await adjusted()).toBe('-19.5');
    expect(await balanceOf('PENDAPATAN')).toBe('-2451250');
    expect(await balanceOf('BELUMTAGIH')).toBe('2451250');
    // Aval tidak bernilai, jadi tidak ada harga pokok maupun selisih.
    expect([await balanceOf('HPP'), await balanceOf('SELISIH')]).toEqual(['0', '0']);
    expect(
      await f.number(`select sum(qty_reserved)::float8::text as n from inventory.stock_balance`),
    ).toBe('0');
    expect((await get(`deliveries/${id}`, users.gudang)).commands).toEqual([]);
    await f.expectReconciled();
    expect(await get('billable-documents', users.fina)).toMatchObject([
      { id, amount: '2451250.00' },
    ]);
  });

  it('kelebihannya masuk stok dulu, sebatas toleransi SO', async () => {
    const id = await shipped('1000');
    expect((await weigh(id, '1020.1')).body.code).toBe('DELIVERY_EXCEEDS');
    await ok(weigh(id, '1020'));
    expect(await onHand('OLI', 'PRT-AVAL')).toBe('0');
    expect(await adjusted()).toBe('20');
    expect(await balanceOf('PENDAPATAN')).toBe('-2550000');
    expect((await get(`sales-orders/${order}`)).status).toBe('CLOSED');
  });

  it('yang batal diambil tetap di tempatnya dan bisa dikirim lagi', async () => {
    const id = await shipped('600');
    await ok(weigh(id, '0'));
    expect(await onHand('OLI', 'PRT-AVAL')).toBe('1000');
    expect(await adjusted()).toBe('0');
    await ok(weigh(await shipped('1000'), '1000'));
    expect(await adjusted()).toBe('0');
  });

  it('SO aval hanya memakai stok aval, dan SO barang tidak bisa memakainya', async () => {
    await f.receive('OLI', '50', '10');
    const good = await balanceIn('PRT-RM');
    expect((await deliver('10', good)).body.code).toBe('BALANCE_UNKNOWN');
    const price = await approvedPrice('PRICE_LIST', [priceLine('OLI', '9000')]);
    const other = await make(
      'sales-orders',
      orderBody('PRICE_LIST', null, [orderLine(price.line, '10')]),
    );
    await ok(command(`sales-orders/${other}`, 'confirm'));
    const otherLine = (await get(`sales-orders/${other}`)).lines[0].id;
    expect((await deliver('10', stock, otherLine, other)).body.code).toBe('BALANCE_UNKNOWN');
    expect((await deliver('10', good, otherLine, other)).status).toBe(201);
  });
});
