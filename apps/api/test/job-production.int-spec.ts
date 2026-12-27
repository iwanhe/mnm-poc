import { beforeEach, describe, expect, it } from 'vitest';
import { selling } from './support/sales.ts';
import { DAY, stockFixture } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const s = selling(f);
const { http, item, loc, other, users } = f;
const { as, center, get, make, ok, confirmedOrder, jobBody, approveJob } = s;

let opan: SignedInUser;
/** BOX: potong di mesin, lalu laminasi oleh vendor. */
let job: string;
/** LEMBAR: cetak di mesin. */
let child: string;

const production = (id: string, user = opan) => get(`jobs/${id}/production`, user);
const version = async (id: string) => (await production(id)).version;
const act = async (id: string, name: string, body: object = {}, user = users.gudang) =>
  http(user, 'post', `jobs/${id}/${name}`, { version: await version(id), ...body });
const operationOf = async (id: string, name: string) =>
  (await production(id)).operations.find((row: { name: string }) => row.name === name).id;
const report = async (id: string, name: string, more: object = {}, user = opan) =>
  http(user, 'post', `jobs/${id}/reports`, {
    operationId: await operationOf(id, name),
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
const reported = async (id: string, name: string, more: object) => {
  const { body } = await report(id, name, more);
  expect(body).toMatchObject({ docNo: expect.stringMatching(/^LP-PRT-/) });
  return body.id as string;
};
const cancelReport = async (id: string, reportId: string) => {
  const { reports } = await production(id);
  const row = reports.find((line: { id: string }) => line.id === reportId);
  return http(opan, 'post', `production-reports/${reportId}/cancel`, {
    version: row.version,
    reason: 'Salah catat',
  });
};
const receive = (id: string, qty: string, more: object = {}, user = users.gudang) =>
  act(id, 'outputs', { qty, lotNo: null, locationId: loc['PRT-FG'], binId: null, ...more }, user);
const balance = (code: string, id: string) =>
  f.number(
    `select coalesce(sum(l.debit - l.credit), 0)::float8::text as n
       from finance.journal_line l join finance.account a on a.id = l.account_id
      where a.code = $1 and l.job_id = $2`,
    [code, id],
  );
const side = (code: string, qty: string, location = 'PRT-WASTE', uomId: string | null = null) => ({
  itemId: item[code],
  qty,
  uomId,
  locationId: loc[location],
  binId: null,
});

beforeEach(async () => {
  opan = await f.user('opan', ['PRODUCTION_OPERATOR'], ['PRT']);
  await s.boxRecipes();
  await f.receive('TINTA', '100', '1000');
  await f.receive('KERTAS', '100', '50000', { lotNo: 'K1' });
  job = await make('jobs', jobBody({ itemId: item.BOX }), as.ppic);
});

describe('laporan produksi', () => {
  it('jam kerja masuk barang dalam proses dengan tarif di tanggal laporan', async () => {
    expect((await report(job, 'POTONG', { qtyGood: '1' })).body.code).toBe('WRONG_STATUS');
    await approveJob(job);
    await f.insert('production.work_rate', {
      work_center_id: center.POTONG,
      valid_from: '2099-01-01',
      machine_rate: '9',
      labour_rate: '9',
      overhead_rate: '9',
      created_by: users.fina.userId,
    });
    await reported(job, 'POTONG', {
      qtyGood: '6000',
      qtyReject: '50',
      machineHours: '2',
      labourHours: '4',
    });
    // 2 jam mesin x 100.000, 4 jam orang x 20.000, dan 2 jam overhead x 30.000.
    expect(await balance('WIP', job)).toBe('340000');
    // Hanya barang dalam proses yang menyebut Job.
    expect(await balance('SERAP', job)).toBe('0');
    expect(await f.balanceOf('SERAP')).toBe('-340000');
    const seen = await production(job);
    expect(seen).toMatchObject({
      operations: [
        { qtyGood: '6000', qtyReject: '50', machineHours: '2', plannedMachineHours: '3' },
        { qtyGood: '0' },
      ],
      reports: [{ status: 'POSTED', shift: 1, cost: null }],
      commands: ['report'],
    });
    expect((await production(job, users.fina)).reports[0].cost).toEqual({
      machine: '200000.00',
      labour: '80000.00',
      overhead: '60000.00',
    });
    expect((await get(`jobs/${job}`)).status).toBe('IN_PROGRESS');
  });

  it('mesin tanpa tarif tetap bisa dilaporkan, tanpa biaya', async () => {
    await approveJob(job);
    // Sebelum tarif pertama berlaku.
    await reported(job, 'POTONG', {
      qtyGood: '10',
      machineHours: '1',
      reportDate: '2019-06-01',
    });
    expect(await balance('WIP', job)).toBe('0');
  });

  it('menolak isi yang tidak masuk akal', async () => {
    await approveJob(job);
    child = (await get(`jobs/${job}`)).children[0].id;
    const code = async (more: object, name = 'POTONG') => (await report(job, name, more)).body.code;
    expect(await code({})).toBe('REPORT_EMPTY');
    expect(await code({ qtyGood: '1', reportDate: '2099-01-01' })).toBe('DATE_IN_FUTURE');
    expect(await code({ qtyGood: '1', labourHours: '1' }, 'Laminasi')).toBe('VENDOR_OPERATION');
    expect(await code({ qtyGood: '1', operationId: await operationOf(child, 'CETAK') })).toBe(
      'OPERATION_UNKNOWN',
    );
    expect(await code({ sideOutputs: [side('BOX', '1')] })).toBe('ITEM_INVALID');
    expect(await code({ sideOutputs: [side('OLI', '1', 'LEM-WASTE')] })).toBe('PLACE_UNKNOWN');
    expect(await code({ sideOutputs: [side('OLI', '1', 'PRT-HOLD')] })).toBe('PLACE_UNKNOWN');
    // Hanya hasil samping di recipe yang boleh bernilai.
    expect(await code({ sideOutputs: [side('OLI', '1', 'PRT-RM')] })).toBe('NOT_BY_PRODUCT');
    const lem = await f.user('lemop', ['PRODUCTION_OPERATOR'], ['LEM']);
    const operationId = await operationOf(job, 'POTONG');
    await http(lem, 'post', `jobs/${job}/reports`, {
      operationId,
      reportDate: DAY,
      shift: 1,
      qtyGood: '1',
      qtyReject: '0',
      machineHours: '0',
      labourHours: '0',
      notes: null,
      sideOutputs: [],
    }).expect(403);
  });

  it('waste dalam RIM menjadi KG di lokasi waste, tanpa nilai', async () => {
    await approveJob(job);
    const lines = { sideOutputs: [side('OLI', '4', 'PRT-WASTE', other.rim)] };
    expect((await report(job, 'POTONG', lines)).body.code).toBe('CONVERSION_MISSING');
    await f.insert('mdm.uom_conversion', {
      from_uom_id: other.rim,
      to_uom_id: other.kg,
      factor: '2.5',
    });
    const id = await reported(job, 'POTONG', lines);
    expect(await f.onHand('OLI', 'PRT-WASTE')).toBe('10');
    expect((await production(job)).reports[0].sideOutputs).toMatchObject([
      { qty: '10', reference: '4 RIM' },
    ]);
    expect(await balance('WIP', job)).toBe('0');
    // Waste hanya dibatalkan bersama laporannya.
    const ledgerId = await f.number(
      `select id::text as n from inventory.stock_ledger where source_type = 'LP'`,
    );
    expect((await act(job, 'outputs/cancel', { ledgerId, reason: 'x' })).body.code).toBe(
      'DOCUMENT_NOT_FOUND',
    );
    await ok(cancelReport(job, id));
    expect(await f.onHand('OLI', 'PRT-WASTE')).toBe('0');
    await f.expectReconciled();
  });

  it('waste item yang wajib lot memakai nomor laporannya', async () => {
    await approveJob(job);
    await reported(job, 'POTONG', { sideOutputs: [side('KERTAS', '1')] });
    const { rows } = await f.query(
      `select t.lot_no, r.report_no from inventory.stock_ledger l
         join inventory.item_lot t on t.id = l.lot_id
         join production.production_report r on r.id = l.source_id`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].lot_no).toBe(rows[0].report_no);
  });

  it('hasil samping di recipe mengurangi biaya Job dengan harga rata-ratanya', async () => {
    await f.receive('OLI', '10', '2000');
    // Recipe yang disetujui tidak bisa diubah, jadi trigger-nya dilewati.
    await f.query('set session_replication_role = replica');
    await f.query(
      `insert into production.recipe_component
         (organization_id, version_id, line_no, kind, item_id, qty, scrap_pct, setup_qty)
       select organization_id, recipe_version_id, 9, 'BY_PRODUCT', $2, 1, 0, 0
         from production.job where id = $1`,
      [job, item.OLI],
    );
    await f.query('reset session_replication_role');
    await approveJob(job);
    await reported(job, 'POTONG', { sideOutputs: [side('OLI', '3', 'PRT-RM')] });
    expect(await balance('WIP', job)).toBe('-6000');
    await f.expectReconciled();
  });

  it('dibatalkan dengan membalik biayanya, sekali saja', async () => {
    await approveJob(job);
    const id = await reported(job, 'POTONG', { qtyGood: '10', machineHours: '1' });
    await ok(cancelReport(job, id));
    expect(await balance('WIP', job)).toBe('0');
    expect((await production(job)).operations[0]).toMatchObject({
      qtyGood: '0',
      machineHours: '0',
    });
    expect((await cancelReport(job, id)).body.code).toBe('WRONG_STATUS');
  });
});

describe('hasil Job', () => {
  beforeEach(async () => {
    await approveJob(job);
    child = (await get(`jobs/${job}`)).children[0].id;
  });

  it('masuk stok dengan biaya estimasi yang dibekukan, sebatas hasil baik proses terakhir', async () => {
    await reported(job, 'POTONG', { qtyGood: '9000' });
    // Hasil proses pertama belum hasil akhir.
    expect((await receive(job, '1')).body.code).toBe('OUTPUT_EXCEEDS');
    const last = await reported(job, 'Laminasi', { qtyGood: '8000' });
    expect((await receive(job, '8000.1')).body.code).toBe('OUTPUT_EXCEEDS');
    for (const place of ['PRT-HOLD', 'PRT-WASTE', 'LEM-FG']) {
      expect((await receive(job, '1', { locationId: loc[place] })).body.code).toBe('PLACE_UNKNOWN');
    }
    await ok(receive(job, '5000'));
    /*
     * LEMBAR: 5,64 KERTAS x 50.000 + cetak 1,1425 x 450.000 + 3,4275 x 25.000 = 881.812,50.
     * BOX: LEMBAR 881.812,50 + TINTA 10.000 + potong 3 x 130.000 + 6 x 20.000
     *      + laminasi 10.000 x 25 = 1.651.812,50, atau 165,18125 per BOX.
     */
    const value = () =>
      f.number(
        `select sum(value)::float8::text as n from inventory.stock_ledger
          where job_id = $1 and txn_type = 'PROD_RECEIPT'`,
        [job],
      );
    expect(await value()).toBe('825906.25');
    expect(await balance('WIP', job)).toBe('-825906.25');
    // Harga bahan yang naik tidak mengubah nilai hasil berikutnya.
    await f.receive('TINTA', '100', '900000');
    await ok(receive(job, '3000'));
    expect(await value()).toBe('1321450');
    expect(await production(job)).toMatchObject({ qtyGood: '8000', qtyReceived: '8000' });

    expect((await cancelReport(job, last)).body.code).toBe('OUTPUT_RECEIVED');
    for (const { ledgerId } of (await production(job)).outputs) {
      await ok(act(job, 'outputs/cancel', { ledgerId, reason: 'Salah hitung' }));
    }
    expect(await balance('WIP', job)).toBe('0');
    expect((await production(job)).qtyReceived).toBe('0');
    await ok(cancelReport(job, last));
    await f.expectReconciled();
  });

  it('material customer tidak dihitung dalam biaya jasa', async () => {
    await f.post([
      {
        txnType: 'MISC_IN',
        itemId: item.TINTA!,
        qty: '10',
        locationId: loc['PRT-RM']!,
        ownerCustomerId: other.customer!,
        reasonCodeId: f.reason.TOLLIN!,
        reference: 'SJ-1',
      },
    ]);
    const order = await confirmedOrder('10000', {}, { salesType: '201' });
    const service = await make(
      'jobs',
      jobBody({ source: 'SALES_ORDER', sourceLineId: order.line }),
      as.ppic,
    );
    await approveJob(service);
    await ok(act(service, 'materials/reserve'));
    await reported(service, 'Laminasi', { qtyGood: '10000' });
    await ok(receive(service, '10000'));
    // Tanpa TINTA 10.000.
    expect(await balance('WIP', service)).toBe('-1641812.5');
  });

  it('satu lot hanya berisi hasil satu Job', async () => {
    await f.query('update mdm.item set lot_control = true where id = $1', [item.LEMBAR]);
    await reported(child, 'CETAK', { qtyGood: '2570' });
    expect((await receive(child, '1')).body.code).toBe('LOT_REQUIRED');
    await ok(receive(child, '1000', { lotNo: 'A-1' }));
    await ok(receive(child, '500', { lotNo: 'A-1' }));
    expect((await production(child)).outputs[0].lot).toMatchObject({ lotNo: 'A-1' });
    const second = await make('jobs', jobBody({ itemId: item.LEMBAR, qty: '100' }), as.ppic);
    await approveJob(second);
    await reported(second, 'CETAK', { qtyGood: '100' });
    expect((await receive(second, '1', { lotNo: 'A-1' })).body.code).toBe('LOT_IN_USE');
    await ok(receive(second, '1', { lotNo: 'A-2' }));
  });

  it('dua penerimaan bersamaan tidak melebihi hasil', async () => {
    await reported(child, 'CETAK', { qtyGood: '100' });
    const now = await version(child);
    const results = await Promise.all(
      [1, 2, 3].map(() =>
        http(users.gudang, 'post', `jobs/${child}/outputs`, {
          version: now,
          qty: '100',
          lotNo: null,
          locationId: loc['PRT-FG'],
          binId: null,
        }),
      ),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([204, 409, 409]);
    expect(await f.onHand('LEMBAR', 'PRT-FG')).toBe('100');
  });

  it('Job turunan dan material staging harus beres sebelum selesai', async () => {
    expect((await act(child, 'complete', {}, as.ppic)).body.code).toBe('WRONG_STATUS');
    await reported(job, 'Laminasi', { qtyGood: '10' });
    await ok(act(job, 'materials/reserve'));
    const { held } = await get(`jobs/${job}/materials`);
    const lines = [{ balanceId: held[0].balanceId, qty: '4' }];
    await ok(act(job, 'materials/stage', { lines }));
    expect((await act(job, 'complete', {}, as.mgr)).body.message).toContain('staging');
    const staged = (await get(`jobs/${job}/materials`)).held.find(
      (row: { staged: boolean }) => row.staged,
    );
    await ok(
      act(job, 'materials/issue', { lines: [{ balanceId: staged.balanceId, qty: '4' }] }, opan),
    );
    expect((await act(job, 'complete', {}, as.mgr)).body.message).toContain('Job turunan');
    await reported(child, 'CETAK', { qtyGood: '10' });
    await ok(act(child, 'complete', {}, as.mgr));
    await ok(act(job, 'complete', {}, as.mgr));
    expect((await get(`jobs/${job}`)).status).toBe('COMPLETED');
    expect((await get(`jobs/${job}/materials`)).held).toEqual([]);
    expect((await production(job, as.mgr)).commands).toEqual(['resume']);
    expect((await report(job, 'POTONG', { qtyGood: '1' })).body.code).toBe('WRONG_STATUS');
    expect((await receive(job, '1')).body.code).toBe('WRONG_STATUS');
    await ok(act(job, 'resume', {}, as.ppic));
    await ok(receive(job, '10'));
  });

  it('hanya user yang ditugaskan di BU Job', async () => {
    await reported(job, 'Laminasi', { qtyGood: '10' });
    const lem = await f.user('lemwh', ['WAREHOUSE'], ['LEM']);
    const now = await version(job);
    const body = { version: now, qty: '1', lotNo: null, locationId: loc['PRT-FG'], binId: null };
    await http(lem, 'post', `jobs/${job}/outputs`, body).expect(403);
    await http(lem, 'get', `jobs/${job}/production`).expect(404);
  });
});
