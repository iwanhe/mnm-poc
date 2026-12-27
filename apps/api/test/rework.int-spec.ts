import { beforeEach, describe, expect, it } from 'vitest';
import { selling } from './support/sales.ts';
import { DAY, stockFixture } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const s = selling(f);
const { http, item, loc, users } = f;
const { as, get, make, command, ok, jobBody, approveJob } = s;

let opan: SignedInUser;
let origin: string;
let lot: string;

const act = async (id: string, name: string, body: object = {}, user = users.gudang) =>
  http(user, 'post', `jobs/${id}/${name}`, {
    version: (await get(`jobs/${id}`)).version,
    ...body,
  });
const report = async (id: string, more: object) => {
  const { operations } = await get(`jobs/${id}/production`);
  const response = await http(opan, 'post', `jobs/${id}/reports`, {
    operationId: operations[0].id,
    reportDate: DAY,
    shift: 1,
    qtyGood: '0',
    qtyReject: '0',
    machineHours: '0',
    labourHours: '0',
    notes: null,
    sideOutputs: [],
    ...more,
  });
  expect(response.status).toBe(201);
};
const receive = (id: string, qty: string, lotNo: string) =>
  act(id, 'outputs', { qty, lotNo, locationId: loc['PRT-FG'], binId: null });
const setLot = async (status: string) => {
  const { version } = await get(`lots/${lot}`, users.qc);
  await ok(http(users.qc, 'post', `lots/${lot}/status`, { version, status, note: null }));
};
const reworkBody = (more: object = {}) =>
  jobBody({ source: 'REWORK', sourceLineId: lot, qty: '100', ...more });
const code = async (more: object = {}, user = as.ppic) =>
  (await http(user, 'post', 'jobs', reworkBody(more))).body.code;
const wip = (id: string) =>
  f.number(
    `select coalesce(sum(l.debit - l.credit), 0)::float8::text as n
       from finance.journal_line l join finance.account a on a.id = l.account_id
      where a.code = 'WIP' and l.job_id = $1`,
    [id],
  );

/** Job LEMBAR yang sudah menghasilkan 100 di lot A-1. */
beforeEach(async () => {
  opan = await f.user('opan', ['PRODUCTION_OPERATOR'], ['PRT']);
  await s.boxRecipes();
  await f.query('update mdm.item set lot_control = true where id = $1', [item.LEMBAR]);
  origin = await make('jobs', jobBody({ itemId: item.LEMBAR, qty: '100' }), as.ppic);
  await approveJob(origin);
  await report(origin, { qtyGood: '100' });
  await ok(receive(origin, '100', 'A-1'));
  lot = await f.number(`select id::text as n from inventory.item_lot where lot_no = 'A-1'`);
});

describe('Job rework', () => {
  it('memakai lot yang gagal, lalu menghasilkan lot baru yang diuji lagi', async () => {
    await setLot('REWORK');
    // Lot yang belum lolos tidak bisa dipesan Job lain.
    const other = await make('jobs', jobBody({ itemId: item.BOX, qty: '100' }), as.ppic);
    await approveJob(other);
    expect((await act(other, 'materials/reserve')).body.code).toBe('NOTHING_TO_RESERVE');

    const id = await make('jobs', reworkBody(), as.ppic);
    expect(await get(`jobs/${id}`)).toMatchObject({
      type: 'REWORK',
      origin: { id: origin },
      reworkLot: { id: lot, docNo: 'A-1' },
      materials: [{ item: { id: item.LEMBAR }, qtyRequired: '100', made: false }],
      operations: [{ name: 'CETAK', machineHours: '0', labourHours: '0' }],
    });
    await approveJob(id);
    expect((await get(`jobs/${id}`)).children).toEqual([]);
    expect((await get(`jobs/${origin}`)).reworks).toMatchObject([{ id }]);

    await ok(act(id, 'materials/reserve'));
    const lines = async () =>
      (await get(`jobs/${id}/materials`)).held.map((row: { balanceId: string; qty: string }) => ({
        balanceId: row.balanceId,
        qty: row.qty,
      }));
    await ok(act(id, 'materials/stage', { lines: await lines() }));
    await ok(act(id, 'materials/issue', { lines: await lines() }, opan));
    // Nilainya pindah ke Job rework; biaya Job asal tidak berubah.
    const moved = Number(await wip(id));
    expect(moved).toBeGreaterThan(0);
    expect(Number(await wip(origin))).toBe(-moved);

    await report(id, { qtyGood: '95', qtyReject: '5', machineHours: '1' });
    expect((await receive(id, '95', 'A-1')).body.code).toBe('LOT_IN_USE');
    await ok(receive(id, '95', 'A-1R'));
    expect(await f.onHand('LEMBAR', 'PRT-FG')).toBe('95');
    // Biaya cetak ulangnya tetap di Job rework sampai ditutup.
    expect(Number(await wip(id))).toBeCloseTo(moved * 0.05 + 450000, 1);
    await f.expectReconciled();
  });

  it('juga dari lokasi penahanan', async () => {
    await f.post([
      {
        txnType: 'TRANSFER_OUT',
        itemId: item.LEMBAR!,
        lotId: lot,
        qty: '100',
        locationId: loc['PRT-FG']!,
        to: { locationId: loc['PRT-HOLD']! },
      },
    ]);
    await setLot('REWORK');
    const id = await make('jobs', reworkBody(), as.ppic);
    await approveJob(id);
    await ok(act(id, 'materials/reserve'));
    expect((await get(`jobs/${id}/materials`)).held).toMatchObject([{ qty: '100' }]);
  });

  it('hanya untuk lot hasil produksi yang diputuskan rework, sebatas isinya', async () => {
    expect(await code()).toBe('WRONG_STATUS');
    await setLot('REWORK');
    expect(await code({ qty: '100.1' })).toBe('JOB_EXCEEDS');
    expect(await code({ sourceLineId: null })).toBe('SOURCE_REQUIRED');
    const lem = await f.user('ppiclem', ['PPIC'], ['LEM']);
    expect(await code({}, lem)).toBe('BU_FORBIDDEN');
    await f.receive('KERTAS', '10', '100', { lotNo: 'K1' });
    const bought = await f.number(
      `select id::text as n from inventory.item_lot where lot_no = 'K1'`,
    );
    expect(await code({ sourceLineId: bought })).toBe('LOT_NOT_PRODUCED');
    // Keputusan yang berubah sebelum diajukan membatalkan rencananya.
    const id = await make('jobs', reworkBody(), as.ppic);
    await setLot('HOLD');
    expect((await command(`jobs/${id}`, 'submit', {}, as.ppic)).body.code).toBe('WRONG_STATUS');
  });

  it('satu lot hanya di satu Job rework yang berjalan', async () => {
    await setLot('REWORK');
    const results = await Promise.all(
      [1, 2, 3].map(() => http(as.ppic, 'post', 'jobs', reworkBody({ qty: '40' }))),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409, 409]);
    const { id } = results.find(({ status }) => status === 201)!.body;
    await ok(command(`jobs/${id}`, 'cancel', { reason: 'Ulang' }, as.ppic));
    expect((await http(as.ppic, 'post', 'jobs', reworkBody())).status).toBe(201);
  });

  it('tetap bisa walau recipe Job asal sudah diganti', async () => {
    await setLot('REWORK');
    const id = await make('jobs', reworkBody(), as.ppic);
    await ok(command(`jobs/${id}`, 'submit', {}, as.ppic));
    await f.query(
      `update production.recipe_version set status = 'OBSOLETE'
        where id = (select recipe_version_id from production.job where id = $1)`,
      [id],
    );
    await ok(f.approve(id, as.mgr));
  });
});
