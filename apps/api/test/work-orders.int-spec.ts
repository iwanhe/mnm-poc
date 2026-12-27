import { beforeEach, describe, expect, it } from 'vitest';
import { engineering } from './support/projects.ts';
import { selling } from './support/sales.ts';
import { DAY, stockFixture } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const s = selling(f);
const e = engineering(f, s);
const { http, item, loc, bu, users, balanceOf } = f;
const { get, make, ok } = s;
const { team, wbs, state, budget, control } = e;

let opan: SignedInUser;
let las: string;
let order: string;

const body = (more: object = {}) => ({
  wbsId: wbs.Potong,
  type: 'FABRICATION',
  description: 'Potong dan las rangka',
  startDate: '2026-12-10',
  endDate: '2027-01-31',
  operations: [{ name: 'Las', workCenterId: las, machineHours: '10', labourHours: '20' }],
  materials: [{ itemId: item.TINTA, qty: '5' }],
  ...more,
});
const detail = (user = team.pima, id = order) => get(`work-orders/${id}`, user);
const act = async (name: string, more: object = {}, user = team.pima, id = order) =>
  http(user, 'post', `work-orders/${id}/${name}`, {
    version: (await detail(user, id)).version,
    ...more,
  });
const report = async (more: object = {}, user = opan) =>
  http(user, 'post', `work-orders/${order}/reports`, {
    operationId: (await detail()).operations[0].id,
    reportDate: DAY,
    machineHours: '4',
    labourHours: '8',
    notes: null,
    ...more,
  });
const stockOf = (code: string, location = 'ENG-RM') =>
  f.number(
    `select id::text as n from inventory.stock_balance where item_id = $1 and location_id = $2`,
    [item[code], loc[location]],
  );
const issue = async (qty: string, balanceId?: string) =>
  act(
    'issue',
    { lines: [{ balanceId: balanceId ?? (await stockOf('TINTA')), qty }] },
    users.gudangEng,
  );

/** Tarif las: mesin 100.000, orang 25.000, dan overhead 20.000 per jam. TINTA 100.000 per KG. */
beforeEach(async () => {
  opan = await f.user('openg', ['PRODUCTION_OPERATOR'], ['ENG']);
  las = await f.insert('production.work_center', {
    code: 'LAS',
    name: 'Las',
    business_unit_id: bu.ENG,
  });
  await f.insert('production.work_rate', {
    work_center_id: las,
    valid_from: '2020-01-01',
    machine_rate: '100000',
    labour_rate: '25000',
    overhead_rate: '20000',
    created_by: users.fina.userId,
  });
  await f.receive('TINTA', '20', '100000', { locationId: loc['ENG-RM'] });
  await budget([
    ['Potong', 'MATERIAL', '600000'],
    ['Potong', 'MACHINE', '1000000'],
    ['Potong', 'LABOUR', '500000'],
    ['Potong', 'OVERHEAD', '200000'],
  ]);
  order = await make('work-orders', body(), team.pima);
});

describe('Work Order', () => {
  it('rencana jamnya memegang anggaran sejak dirilis, lalu digantikan jam aktual', async () => {
    expect((await detail()).commands).toEqual(['update', 'release', 'cancel']);
    expect((await report()).body.code).toBe('WRONG_STATUS');
    expect(await control('Potong', 'MACHINE')).toEqual([1000000, 0, 0, 0, 1000000]);
    await ok(act('release'));
    expect((await act('complete')).body.code).toBe('WRONG_STATUS');
    expect(await control('Potong', 'MACHINE')).toEqual([1000000, 1000000, 0, 0, 0]);
    expect(await control('Potong', 'LABOUR')).toEqual([500000, 500000, 0, 0, 0]);

    expect((await report()).status).toBe(201);
    expect(await control('Potong', 'MACHINE')).toEqual([1000000, 600000, 0, 400000, 0]);
    expect(await control('Potong', 'LABOUR')).toEqual([500000, 300000, 0, 200000, 0]);
    expect(await control('Potong', 'OVERHEAD')).toEqual([200000, 120000, 0, 80000, 0]);
    expect(await balanceOf('PROYEK')).toBe('680000');
    expect(await balanceOf('SERAP')).toBe('-680000');
    const now = await detail();
    expect(now).toMatchObject({
      status: 'IN_PROGRESS',
      wbs: { projectId: state.project, code: '1' },
      operations: [{ machineHours: '4', plannedMachineHours: '10', labourHours: '8' }],
      reports: [{ operation: 'Las', cost: '680000.00', cancelled: false }],
    });
    expect((await detail(opan)).reports[0].cost).toBeNull();

    // Selesai berarti sisa rencananya dilepas.
    await ok(act('complete'));
    expect(await control('Potong', 'MACHINE')).toEqual([1000000, 0, 0, 400000, 600000]);
    expect((await report()).body.code).toBe('WRONG_STATUS');
    await ok(act('resume'));
    expect(await control('Potong', 'MACHINE')).toEqual([1000000, 600000, 0, 400000, 0]);

    // Anggaran yang dilepas sudah dipakai Work Order lain, jadi tidak bisa dilanjutkan.
    await ok(act('complete'));
    const operations = [{ name: 'Las', workCenterId: las, machineHours: '5', labourHours: '10' }];
    const other = await make('work-orders', body({ operations }), team.pima);
    await ok(act('release', {}, team.pima, other));
    expect((await act('resume')).body.code).toBe('BUDGET_EXCEEDED');
  });

  it('jam di luar rencana ditolak bila anggarannya habis', async () => {
    await ok(act('release'));
    expect((await report({ machineHours: '10', labourHours: '0' })).status).toBe(201);
    expect((await report({ machineHours: '0.1', labourHours: '0' })).body.code).toBe(
      'BUDGET_EXCEEDED',
    );
    expect((await detail()).reports).toHaveLength(1);
    // Work Order lain di pekerjaan yang sama tidak bisa dirilis lagi.
    const second = await make('work-orders', body({ type: 'REWORK' }), team.pima);
    expect((await act('release', {}, team.pima, second)).body.code).toBe('BUDGET_EXCEEDED');
  });

  it('membatalkan laporan mengembalikan rencana dan biayanya', async () => {
    await ok(act('release'));
    const { id } = (await report()).body;
    await ok(act('reports/cancel', { reportId: id, reason: 'Salah jam' }, opan));
    expect(await control('Potong', 'MACHINE')).toEqual([1000000, 1000000, 0, 0, 0]);
    expect(await balanceOf('PROYEK')).toBe('0');
    expect((await act('reports/cancel', { reportId: id, reason: 'Lagi' }, opan)).body.code).toBe(
      'WRONG_STATUS',
    );
  });

  it('material keluar sebatas rencana dan anggaran, dan bisa dikembalikan', async () => {
    expect((await issue('1')).body.code).toBe('WRONG_STATUS');
    await ok(act('release'));
    expect((await issue('5.1')).body.code).toBe('ISSUE_EXCEEDS');
    await ok(issue('5'));
    expect(await control('Potong', 'MATERIAL')).toEqual([600000, 0, 0, 500000, 100000]);
    expect((await issue('0.1')).body.code).toBe('ISSUE_EXCEEDS');
    await ok(act('materials', { itemId: item.TINTA, qty: '3' }));
    expect((await issue('2')).body.code).toBe('BUDGET_EXCEEDED');
    await ok(issue('1'));
    const { issues, materials } = await detail();
    expect(materials[0]).toMatchObject({ qtyPlanned: '8', qtyIssued: '6' });
    const [, first] = issues;
    expect(first).toMatchObject({ qty: '5', value: '500000.00' });
    const back = { ledgerId: first.ledgerId, qty: '2', reason: 'Sisa' };
    const other = await make('work-orders', body({ operations: [] }), team.pima);
    await ok(act('release', {}, team.pima, other));
    expect((await act('return', back, users.gudangEng, other)).status).toBe(404);
    await ok(act('return', back, users.gudangEng));
    expect(await control('Potong', 'MATERIAL')).toEqual([600000, 0, 0, 400000, 200000]);
    expect((await detail()).materials[0].qtyIssued).toBe('4');
    await f.expectReconciled();
  });

  it('hanya stok siap pakai milik sendiri, item yang direncanakan, di BU proyek', async () => {
    await ok(act('release'));
    await f.receive('OLI', '5', '1000', { locationId: loc['ENG-RM'] });
    expect((await issue('1', await stockOf('OLI'))).body.code).toBe('STOCK_MISMATCH');
    await f.receive('TINTA', '5', '1000');
    expect((await issue('1', await stockOf('TINTA', 'PRT-RM'))).body.code).toBe('STOCK_MISMATCH');
    await f.receive('TINTA', '5', '1000', { locationId: loc['ENG-HOLD'] });
    expect((await issue('1', await stockOf('TINTA', 'ENG-HOLD'))).body.code).toBe('STOCK_MISMATCH');
    const usable = await get(`work-orders/${order}/stock`, users.gudangEng);
    const stock = await stockOf('TINTA');
    expect(usable.map(({ id }: { id: string }) => id)).toEqual([stock]);
    const twice = await act(
      'issue',
      {
        lines: [
          { balanceId: stock, qty: '3' },
          { balanceId: stock, qty: '3' },
        ],
      },
      users.gudangEng,
    );
    expect(twice.body.code).toBe('LINE_DUPLICATE');
  });

  it('dibatalkan hanya selama belum punya biaya', async () => {
    await ok(act('release'));
    await ok(issue('1'));
    expect((await act('cancel', { reason: 'Batal' })).body.code).toBe('WRONG_STATUS');
    const [line] = (await detail()).issues;
    await ok(
      act('return', { ledgerId: line.ledgerId, qty: '1', reason: 'Batal' }, users.gudangEng),
    );
    const { id } = (await report()).body;
    expect((await act('cancel', { reason: 'Batal' })).body.code).toBe('WRONG_STATUS');
    await ok(act('reports/cancel', { reportId: id, reason: 'Batal' }, opan));
    await ok(act('cancel', { reason: 'Batal' }));
    expect(await control('Potong', 'MACHINE')).toEqual([1000000, 0, 0, 0, 1000000]);
    expect((await detail()).commands).toEqual([]);
  });

  it('isinya diperiksa saat dibuat dan diubah', async () => {
    const code = async (more: object, user = team.pima) =>
      (await http(user, 'post', 'work-orders', body(more))).body.code;
    const line = { name: 'Las', workCenterId: las, machineHours: '0', labourHours: '0' };
    expect(await code({ operations: [line] })).toBe('HOURS_REQUIRED');
    expect(
      await code({ operations: [{ ...line, machineHours: '1', workCenterId: s.center.CETAK }] }),
    ).toBe('WORK_CENTER_INVALID');
    expect(await code({ endDate: '2026-12-09' })).toBe('DATES_INVALID');
    const put = async (more: object) => {
      const { wbsId: _, ...content } = body(more);
      return http(team.pima, 'put', `work-orders/${order}`, {
        ...content,
        version: (await detail()).version,
      });
    };
    await ok(put({ operations: [], materials: [] }));
    expect((await act('release')).body.code).toBe('WORK_ORDER_EMPTY');
    await ok(put({ description: 'Las saja' }));
    await ok(act('release'));
    expect((await put({})).body.code).toBe('WRONG_STATUS');
    const prt = await f.user('pmprt', ['PROJECT_MANAGER'], ['PRT']);
    await http(prt, 'get', `work-orders/${order}`).expect(404);
    const { version } = await detail();
    await http(prt, 'post', `work-orders/${order}/complete`, { version }).expect(403);
    expect((await get('work-orders', prt)).total).toBe(0);
    expect((await get('work-orders?search=las saja', team.pima)).items).toHaveLength(1);
    expect((await http(prt, 'post', 'work-orders', body())).status).toBe(403);
  });

  it('pekerjaan yang punya Work Order tidak bisa dihapus atau dirinci', async () => {
    const pasang = wbs.Pasang;
    await make('work-orders', body({ wbsId: pasang }), team.pima);
    const project = `projects/${state.project}`;
    const found = (await get(project, team.pima)).wbs.find(
      (row: { id: string }) => row.id === pasang,
    );
    expect(found.removable).toBe(false);
    await http(team.pima, 'post', `${project}/wbs/${pasang}/remove`).expect(409);
    await http(team.pima, 'post', `${project}/wbs`, { parentId: pasang, name: 'Rinci' }).expect(
      409,
    );
  });

  it('jamnya wajib diisi dan tidak dari masa depan', async () => {
    await ok(act('release'));
    expect((await report({ machineHours: '0', labourHours: '0' })).body.code).toBe('REPORT_EMPTY');
    expect((await report({ reportDate: '2099-01-01' })).body.code).toBe('DATE_IN_FUTURE');
    expect((await report({ operationId: wbs.Potong })).body.code).toBe('OPERATION_UNKNOWN');
  });
});
