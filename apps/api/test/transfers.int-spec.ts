import { describe, expect, it } from 'vitest';
import type { SignedInUser } from './support/test-users.ts';
import { stockFixture } from './support/stock-fixture.ts';

const f = stockFixture();
const { http, item, loc, users } = f;

const balanceOf = async (code = 'TINTA', location = 'PRT-RM') =>
  f.number(
    `select id::text as n from inventory.stock_balance where item_id = $1 and location_id = $2`,
    [item[code], loc[location]],
  );
const reserved = () =>
  f.number('select sum(qty_reserved)::float8::text as n from inventory.stock_balance');

const body = async (changes: object = {}) => ({
  type: 'INTERNAL',
  toLocationId: loc['PRT-FG'],
  toBinId: null,
  needDate: null,
  notes: null,
  lines: [{ balanceId: await balanceOf(), qty: '4' }],
  ...changes,
});
const create = async (changes: object = {}, as = users.gudang) =>
  http(as, 'post', 'stock-transfers', await body(changes));
const created = async (changes: object = {}, as = users.gudang): Promise<string> => {
  const response = await create(changes, as);
  expect(response.status).toBe(201);
  return response.body.id;
};
const detail = async (id: string, as: SignedInUser = users.gudang) =>
  (await http(as, 'get', `stock-transfers/${id}`).expect(200)).body;
const command = async (id: string, name: string, as: SignedInUser = users.gudang) =>
  http(as, 'post', `stock-transfers/${id}/${name}`, { version: (await detail(id)).version });

describe('transfer', () => {
  it('REQ-5.10: dalam satu gudang langsung selesai', async () => {
    await f.receive('TINTA', '10', '100');
    const id = await created();
    expect(await detail(id)).toMatchObject({
      status: 'DRAFT',
      crossBusinessUnit: false,
      commands: ['update', 'reserve', 'post', 'cancel'],
    });
    await command(id, 'post').then(({ status }) => expect(status).toBe(204));
    expect(await detail(id)).toMatchObject({ status: 'POSTED', commands: [] });
    expect(await f.onHand('TINTA', 'PRT-FG')).toBe('4');
    expect((await command(id, 'post')).body.code).toBe('WRONG_STATUS');
    expect((await command(id, 'cancel')).body.code).toBe('WRONG_STATUS');
    await f.expectReconciled();
  });

  it('REQ-5.11, 5.13: antar alamat lewat perjalanan, dan hanya bisa diterima sekali', async () => {
    await f.receive('TINTA', '10', '100');
    const id = await created({ type: 'INTER_WAREHOUSE', toLocationId: loc['ENG-RM'] });
    await command(id, 'post');
    expect(await detail(id, users.gudangEng)).toMatchObject({
      status: 'IN_TRANSIT',
      crossBusinessUnit: true,
      commands: ['receive'],
    });
    expect((await detail(id)).commands).toEqual([]);
    expect(await f.onHand('TINTA', 'PRT-IN_TRANSIT')).toBe('4');
    expect((await command(id, 'receive')).body.code).toBe('BU_FORBIDDEN');

    const { version } = await detail(id);
    const results = await Promise.all(
      [1, 2].map(() => http(users.gudangEng, 'post', `stock-transfers/${id}/receive`, { version })),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([204, 409]);
    expect((await command(id, 'receive', users.gudangEng)).body.code).toBe('WRONG_STATUS');
    expect(await f.onHand('TINTA', 'ENG-RM')).toBe('4');
    expect(await f.onHand('TINTA', 'PRT-IN_TRANSIT')).toBe('0');
    await f.expectReconciled();
  });

  it('antar gudang di alamat yang sama langsung selesai, dengan jurnal antar BU', async () => {
    await f.receive('TINTA', '10', '100');
    const id = await created({ type: 'INTER_WAREHOUSE', toLocationId: loc['LEM-RM'] });
    await command(id, 'post');
    expect((await detail(id)).status).toBe('POSTED');
    expect(await f.onHand('TINTA', 'LEM-RM')).toBe('4');
    await f.expectReconciled();
  });

  it('REQ-5.12 dan jenis transfer diperiksa saat disimpan', async () => {
    await f.receive('TINTA', '10', '100');
    await f.receive('OLI', '10', '100', { locationId: loc['PRT-FG']! });
    const staging = loc['PRT-WIP_STAGING'];
    const line = { balanceId: await balanceOf(), qty: '1' };
    for (const [code, changes] of [
      ['PRODUCTION_STAGING', { type: 'TO_PRODUCTION', toLocationId: staging }],
      ['PRODUCTION_STAGING', { type: 'TO_PRODUCTION', needDate: '2026-01-05' }],
      ['PRODUCTION_STAGING', { type: 'PRODUCTION_RETURN' }],
      ['TRANSFER_TYPE_MISMATCH', { type: 'INTER_WAREHOUSE' }],
      ['TRANSFER_TYPE_MISMATCH', { toLocationId: loc['LEM-RM'] }],
      ['PLACE_UNKNOWN', { toLocationId: loc['PRT-IN_TRANSIT'] }],
      ['LINES_INVALID', { lines: [line, line] }],
      [
        'MIXED_LOCATIONS',
        { lines: [line, { balanceId: await balanceOf('OLI', 'PRT-FG'), qty: '1' }] },
      ],
      ['VALIDATION_FAILED', { lines: [] }],
    ] as const) {
      expect((await create(changes)).body.code).toBe(code);
    }
    const production = {
      type: 'TO_PRODUCTION',
      toLocationId: staging,
      needDate: '2026-01-05',
    };
    const ppic = await f.user('ppic', ['PPIC'], ['PRT']);
    const id = await created(production, ppic);
    await command(id, 'post', ppic).then(({ status }) => expect(status).toBe(204));
  });

  it('hanya BU asal yang bisa membuat; BU lain tidak melihatnya', async () => {
    await f.receive('TINTA', '10', '100');
    expect((await create({}, users.gudangEng)).body.code).toBe('BU_FORBIDDEN');
    const id = await created();
    await http(users.gudangEng, 'get', `stock-transfers/${id}`).expect(404);
    expect((await http(users.gudangEng, 'get', 'stock-transfers')).body.total).toBe(0);
    const { body: list } = await http(users.gudang, 'get', 'stock-transfers?search=tinta');
    expect(list.items).toMatchObject([{ id, from: { code: 'PRT-RM' }, to: { code: 'PRT-FG' } }]);
  });

  it('draft bisa diubah, dan versi usang ditolak', async () => {
    await f.receive('TINTA', '10', '100');
    const id = await created();
    const change = { ...(await body({ notes: 'Baru' })), version: 1 };
    await http(users.gudang, 'put', `stock-transfers/${id}`, change).expect(204);
    expect(await detail(id)).toMatchObject({ notes: 'Baru', lines: [{ qty: '4' }], version: 2 });
    const stale = await http(users.gudang, 'put', `stock-transfers/${id}`, change);
    expect(stale.body.code).toBe('VERSION_CONFLICT');
    await command(id, 'reserve');
    const locked = await http(users.gudang, 'put', `stock-transfers/${id}`, {
      ...change,
      version: 3,
    });
    expect(locked.body.code).toBe('WRONG_STATUS');
  });
});

describe('pesanan stok', () => {
  it('mengurangi yang tersedia, dipakai saat posting, dan dilepas saat batal', async () => {
    await f.receive('TINTA', '10', '100');
    const id = await created({ lines: [{ balanceId: await balanceOf(), qty: '7' }] });
    await command(id, 'reserve').then(({ status }) => expect(status).toBe(204));
    const { body: balances } = await http(users.gudang, 'get', 'stock-balances');
    expect(balances.items).toMatchObject([{ qtyOnHand: '10', qtyAvailable: '3' }]);

    const issue = {
      txnType: 'ISSUE' as const,
      itemId: item.TINTA!,
      qty: '4',
      locationId: loc['PRT-RM']!,
    };
    await expect(f.post([issue])).rejects.toMatchObject({
      response: {
        message: 'Stok RM.BHN.0000000001 tidak cukup: saldo 10, dipesan 7, diminta 4',
      },
    });
    await f.post([{ ...issue, qty: '3' }]);

    await command(id, 'post').then(({ status }) => expect(status).toBe(204));
    expect(await f.onHand('TINTA', 'PRT-FG')).toBe('7');
    expect(await reserved()).toBe('0');

    await f.receive('TINTA', '5', '100');
    const other = await created();
    await command(other, 'reserve');
    expect(await reserved()).toBe('4');
    await command(other, 'cancel').then(({ status }) => expect(status).toBe(204));
    expect(await reserved()).toBe('0');
    expect((await detail(other)).status).toBe('CANCELLED');
    await f.expectReconciled();
  });

  it('dua pesanan bersamaan tidak melebihi stok', async () => {
    await f.receive('TINTA', '10', '100');
    const line = { lines: [{ balanceId: await balanceOf(), qty: '6' }] };
    const ids = [await created(line), await created(line)];
    const results = await Promise.all(ids.map((id) => command(id, 'reserve')));
    expect(results.map(({ status }) => status).sort()).toEqual([204, 409]);
    expect(await reserved()).toBe('6');
  });

  it('REQ-5.8: lot karantina tidak bisa dipesan ke lokasi selain penahanan', async () => {
    await f.receive('KERTAS', '10', '100', { lotNo: 'L1' });
    const line = { lines: [{ balanceId: await balanceOf('KERTAS'), qty: '6' }] };
    expect((await command(await created(line), 'reserve')).body.code).toBe('LOT_NOT_RELEASED');
    const { body: balances } = await http(users.gudang, 'get', 'stock-balances');
    expect(balances.items).toMatchObject([{ qtyOnHand: '10', qtyAvailable: '0' }]);
    const hold = await created({ ...line, toLocationId: loc['PRT-HOLD'] });
    await command(hold, 'reserve').then(({ status }) => expect(status).toBe(204));
  });
});
