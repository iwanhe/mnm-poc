import { beforeEach, describe, expect, it } from 'vitest';
import { StockPostingService } from '../src/modules/inventory/stock-posting.service.js';
import { DAY, stockFixture } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const { http, item, loc, reason, users, other } = f;

let ppic: SignedInUser;

beforeEach(async () => {
  ppic = await f.user('ppic', ['PPIC'], ['PRT']);
});

const detail = async (id: string, as: SignedInUser = users.fina) =>
  (await http(as, 'get', `stock-counts/${id}`).expect(200)).body;
const command = async (id: string, name: string, as: SignedInUser) =>
  http(as, 'post', `stock-counts/${id}/${name}`, { version: (await detail(id)).version });
const plan = (changes: object = {}) =>
  http(users.fina, 'post', 'stock-counts', {
    month: '2026-01',
    warehouseId: other['WH-PRT'],
    locationId: null,
    ...changes,
  });
const counting = async (changes: object = {}): Promise<string> => {
  const { body } = await plan(changes).expect(201);
  await command(body.id, 'snapshot', ppic).then(({ status }) => expect(status).toBe(204));
  return body.id;
};
const enter = async (
  id: string,
  counted: (string | null)[],
  baNo: string | null = 'BA-1',
  as = users.gudang,
) => {
  const { lines, version } = await detail(id);
  return http(as, 'put', `stock-counts/${id}/lines`, {
    version,
    baNo,
    lines: counted.map((countedQty, index) => ({
      lineId: lines[index].id,
      countedQty,
      varianceNote: null,
    })),
  });
};
const issue = (location = 'PRT-RM') =>
  f.post([{ txnType: 'ISSUE', itemId: item.TINTA!, qty: '1', locationId: loc[location]! }]);
const code = (value: string) => ({ response: { code: value } });

describe('stock opname', () => {
  it('REQ-5.23 s.d. 5.26: saldo akhir sama dengan hasil hitung, dengan jurnal selisihnya', async () => {
    await f.receive('OLI', '10', '100');
    await f.receive('TINTA', '20', '50');
    await f.receive('TINTA', '5', '50', { locationId: loc['PRT-FG']! });
    const id = await counting();
    // Urut lokasi, lalu item: FG tinta, RM tinta, RM oli.
    expect(await detail(id)).toMatchObject({
      status: 'COUNTING',
      lines: [{ systemQty: '5' }, { systemQty: '20' }, { systemQty: '10' }],
    });
    expect((await command(id, 'snapshot', ppic)).body.code).toBe('WRONG_STATUS');

    expect((await enter(id, ['5', '17.5', null])).status).toBe(204);
    expect((await command(id, 'submit', users.gudang)).body.code).toBe('COUNT_INCOMPLETE');
    await enter(id, ['5', '17.5', '12'], null);
    expect((await command(id, 'submit', users.gudang)).body.code).toBe('COUNT_INCOMPLETE');
    await enter(id, ['5', '17.5', '12']);
    expect((await detail(id)).lines[1]).toMatchObject({
      varianceQty: '-2.5',
      varianceValue: '-125.00',
    });
    expect((await detail(id, users.gudang)).lines[1].varianceValue).toBeNull();

    expect((await command(id, 'submit', users.gudang)).status).toBe(204);
    expect((await enter(id, ['1'])).body.code).toBe('WRONG_STATUS');
    expect((await f.approve(id, users.fina)).status).toBe(204);
    expect((await detail(id)).status).toBe('POSTED');
    expect(await f.onHand('TINTA', 'PRT-RM')).toBe('17.5');
    expect(await f.onHand('OLI', 'PRT-RM')).toBe('12');
    expect(await f.onHand('TINTA', 'PRT-FG')).toBe('5');
    expect(
      await f.number(
        'select sum(debit - credit)::float8::text as n from finance.journal_line where account_id = $1',
        [f.account.SELISIH],
      ),
    ).toBe('-75');
    await f.expectReconciled();
  });

  it('stok dibekukan sejak snapshot sampai selesai, hanya di lokasi yang dihitung', async () => {
    const [received] = await f.receive('TINTA', '20', '50');
    await f.receive('TINTA', '5', '50', { locationId: loc['PRT-FG']! });
    await f.receive('TINTA', '5', '50', { locationId: loc['LEM-RM']! });
    const id = await counting({ locationId: loc['PRT-RM'] });
    expect((await detail(id)).lines).toHaveLength(1);
    await expect(issue()).rejects.toMatchObject(code('LOCATION_COUNTING'));
    await expect(f.receive('TINTA', '1', '1')).rejects.toMatchObject(code('LOCATION_COUNTING'));
    await expect(
      f.post([
        {
          txnType: 'TRANSFER_OUT',
          itemId: item.TINTA!,
          qty: '1',
          locationId: loc['PRT-FG']!,
          to: { locationId: loc['PRT-RM']! },
        },
      ]),
    ).rejects.toMatchObject(code('LOCATION_COUNTING'));
    await expect(
      f.db().run(users.gudang, (tx) =>
        f.service(StockPostingService).reverse(tx, users.gudang, {
          txnDate: DAY,
          entries: [{ ledgerId: received!.id }],
        }),
      ),
    ).rejects.toMatchObject(code('LOCATION_COUNTING'));
    await issue('PRT-FG');
    await issue('LEM-RM');

    await enter(id, ['20']);
    await command(id, 'submit', users.gudang);
    await expect(issue()).rejects.toMatchObject(code('LOCATION_COUNTING'));
    await http(users.gudang, 'post', `stock-counts/${id}/withdraw`).expect(204);
    expect((await detail(id)).status).toBe('COUNTING');
    expect((await command(id, 'cancel', users.fina)).status).toBe(204);
    await issue();
  });

  it('opname satu gudang tidak menyentuh barang dalam perjalanan dan yang dipinjam', async () => {
    await f.receive('TINTA', '20', '50');
    const move = { txnType: 'TRANSFER_OUT' as const, itemId: item.TINTA!, qty: '2' };
    for (const target of ['PRT-IN_TRANSIT', 'PRT-DEPT_LOAN']) {
      await f.post([{ ...move, locationId: loc['PRT-RM']!, to: { locationId: loc[target]! } }]);
    }
    expect((await detail(await counting())).lines).toMatchObject([{ systemQty: '16' }]);
    await f.post([
      {
        ...move,
        locationId: loc['PRT-IN_TRANSIT']!,
        to: { locationId: loc['PRT-DEPT_LOAN']! },
      },
    ]);
  });

  it('REQ-4.25: satu opname per gudang per bulan, dan yang batal boleh diulang', async () => {
    await f.receive('TINTA', '20', '50');
    const results = await Promise.all([plan(), plan()]);
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
    const { id } = results.find(({ status }) => status === 201)!.body;
    await plan({ month: '2026-02' }).expect(201);
    await command(id, 'cancel', users.fina);
    await plan().expect(201);
    expect((await plan({ month: '2026-13' })).status).toBe(400);
    expect((await plan({ month: '2026-03', locationId: loc['LEM-RM'] })).body.code).toBe(
      'PLACE_UNKNOWN',
    );
  });

  it('gudang kosong tidak bisa di-snapshot, dan BU lain tidak bisa mengisi', async () => {
    const { body } = await plan().expect(201);
    expect((await command(body.id, 'snapshot', ppic)).body.code).toBe('NOTHING_TO_COUNT');
    await f.receive('TINTA', '20', '50');
    await command(body.id, 'snapshot', ppic);
    expect((await enter(body.id, ['20'], 'BA', users.gudangEng)).body.code).toBe('BU_FORBIDDEN');
    await http(users.gudangEng, 'get', `stock-counts/${body.id}`).expect(404);
  });

  it('posting yang bersamaan dengan snapshot ikut terhitung atau ditolak, tidak pernah hilang', async () => {
    await f.receive('TINTA', '100', '50');
    const { body } = await plan().expect(201);
    const { version } = await detail(body.id);
    const posts = Array.from({ length: 15 }, () => issue());
    const snap = http(ppic, 'post', `stock-counts/${body.id}/snapshot`, { version });
    const [snapped] = await Promise.all([snap, Promise.allSettled(posts)]);
    expect(snapped.status).toBe(204);
    const [line] = (await detail(body.id)).lines;
    expect(line.systemQty).toBe(await f.onHand('TINTA', 'PRT-RM'));
  });
});

describe('konversi aval', () => {
  const body = async (changes: object = {}) => ({
    sourceBalanceId: await f.number(
      `select id::text as n from inventory.stock_balance where location_id = $1`,
      [loc['PRT-WASTE']],
    ),
    sourceQty: '3',
    targetItemId: item.OLI,
    targetLocationId: loc['PRT-AVAL'],
    targetBinId: null,
    targetLotNo: null,
    weightKg: '12.5',
    baNo: 'BA-9',
    ...changes,
  });
  const convert = async (changes: object = {}, as = users.gudang) =>
    http(as, 'post', 'aval-conversions', await body(changes));

  it('REQ-5.27: waste keluar dan aval masuk sekaligus, tanpa nilai dan tanpa jurnal', async () => {
    await f.post([
      {
        txnType: 'MISC_IN',
        itemId: item.TINTA!,
        qty: '10',
        locationId: loc['PRT-WASTE']!,
        reasonCodeId: reason.AVAL,
        reference: 'BA-1',
      },
    ]);
    expect((await convert({}, users.gudangEng)).body.code).toBe('BU_FORBIDDEN');
    expect((await convert({ targetLocationId: loc['PRT-RM'] })).body.code).toBe('PLACE_UNKNOWN');
    const lem = await f.user('gudang-lem', ['WAREHOUSE'], ['LEM']);
    expect((await convert({ targetLocationId: loc['LEM-AVAL'] }, lem)).body.code).toBe(
      'BU_FORBIDDEN',
    );
    await f.receive('TINTA', '10', '50');
    const sourceBalanceId = await f.number(
      'select id::text as n from inventory.stock_balance where location_id = $1',
      [loc['PRT-RM']],
    );
    expect((await convert({ sourceBalanceId })).body.code).toBe('PLACE_UNKNOWN');
    expect((await convert({ sourceQty: '11' })).body.code).toBe('STOCK_INSUFFICIENT');
    await f.query('update mdm.item set uom_id = $1 where id = $2', [other.rim, item.KERTAS]);
    expect((await convert({ targetItemId: item.KERTAS })).body.code).toBe('TARGET_NOT_KG');

    expect((await convert()).status).toBe(201);
    expect(await f.onHand('TINTA', 'PRT-WASTE')).toBe('7');
    expect(await f.onHand('OLI', 'PRT-AVAL')).toBe('12.5');
    expect(await f.number('select count(*)::text as n from finance.journal')).toBe('1');
    const { body: listed } = await http(users.gudang, 'get', 'aval-conversions?search=BA-9');
    expect(listed.items).toMatchObject([{ sourceQty: '3', weightKg: '12.5', baNo: 'BA-9' }]);
    await expect(f.query('update inventory.aval_conversion set weight_kg = 1')).rejects.toThrow(
      'IMMUTABLE',
    );
    await f.expectReconciled();
  });
});
