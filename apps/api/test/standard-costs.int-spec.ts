import { beforeEach, describe, expect, it } from 'vitest';
import { selling } from './support/sales.ts';
import { DAY, stockFixture } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const s = selling(f);
const { http, bu, item, loc, users } = f;
const { as, center, get, make, ok, jobBody, approveJob } = s;

let year: number;

const calculate = (more: object = {}, user = users.fina) =>
  http(user, 'post', 'standard-costs', { businessUnitId: bu.PRT, year, ...more });
const standards = async (query = '') => (await get(`standard-costs${query}`, users.fina)).items;
const of = async (code: string) =>
  (await standards()).find((row: { item: { id: string } }) => row.item.id === item[code]);

beforeEach(async () => {
  year = Number(
    await f.number(`select extract(year from now() at time zone 'Asia/Jakarta')::text as n`),
  );
  await s.boxRecipes();
  await f.receive('KERTAS', '100', '50000', { lotNo: 'K1' });
  await f.receive('TINTA', '100', '1000');
});

describe('biaya standar', () => {
  it('dihitung dari recipe untuk satu kali pembuatan, termasuk barang setengah jadinya', async () => {
    await ok(calculate());
    /*
     * LEMBAR per 500: 1,5 KERTAS x 50.000, cetak 0,625 jam x 400.000 dan overhead x 50.000,
     * orang 1,875 jam x 25.000.
     */
    expect(await of('LEMBAR')).toMatchObject({
      year,
      batchQty: '500',
      unpriced: null,
      unitCost: '806.25',
      lines: [
        { costType: 'PAPER', unitCost: '150' },
        { costType: 'LABOUR', unitCost: '93.75' },
        { costType: 'MACHINE', unitCost: '500' },
        { costType: 'OVERHEAD', unitCost: '62.5' },
      ],
    });
    // Sama dengan estimasi Job untuk qty yang sama, karena harga dan tarifnya sama.
    const box = await of('BOX');
    const job = await make('jobs', jobBody({ itemId: item.BOX, qty: box.batchQty }), as.ppic);
    await approveJob(job);
    const cost = await get(`jobs/${job}/cost`, users.fina);
    expect(cost.standard).toBe(cost.estimate);
    for (const line of cost.lines) expect(line.standard).toBe(line.estimate);
  });

  it('tidak berubah sepanjang tahun, kecuali yang dulu belum lengkap', async () => {
    await f.query(`set session_replication_role = replica`);
    await f.query('delete from production.work_rate where work_center_id = $1', [center.CETAK]);
    await f.query(`reset session_replication_role`);
    await ok(calculate());
    expect((await of('LEMBAR')).unpriced).toBe('CETAK');
    expect((await of('LEMBAR')).unitCost).toBe('150');
    await f.insert('production.work_rate', {
      work_center_id: center.CETAK,
      valid_from: '2020-01-01',
      machine_rate: '400000',
      labour_rate: '25000',
      overhead_rate: '50000',
      created_by: users.fina.userId,
    });
    await ok(calculate());
    expect(await of('LEMBAR')).toMatchObject({ unpriced: null, unitCost: '806.25' });
    await f.receive('TINTA', '1000', '900000');
    expect((await calculate()).body.code).toBe('NOTHING_TO_CALCULATE');
    // Tahun berikutnya memakai harga yang baru.
    await ok(calculate({ year: year + 1 }));
    const rows = await standards(`?search=${encodeURIComponent('Item BOX')}`);
    expect(rows.map((row: { year: number }) => row.year)).toEqual([year + 1, year]);
    expect(Number(rows[0].unitCost)).toBeGreaterThan(Number(rows[1].unitCost));
    expect(await standards(`?year=${year}`)).toHaveLength(2);
  });

  it('material yang belum pernah dibeli disebut, bukan diam-diam dihitung nol', async () => {
    f.allowMismatch();
    await f.query('delete from inventory.item_valuation where item_id = $1', [item.TINTA]);
    await f.query('alter table inventory.stock_ledger disable trigger stock_ledger_immutable');
    await f.query('delete from inventory.stock_ledger where item_id = $1', [item.TINTA]);
    await f.query('alter table inventory.stock_ledger enable trigger stock_ledger_immutable');
    await ok(calculate());
    expect((await of('BOX')).unpriced).toBe('RM.BHN.0000000001');
    expect((await of('LEMBAR')).unpriced).toBeNull();
  });

  it('hanya untuk tahun ini dan sesudahnya, di BU yang ditugaskan', async () => {
    expect((await calculate({ year: year - 1 })).body.code).toBe('YEAR_PASSED');
    const lem = await f.user('finlem', ['FINANCE'], ['LEM']);
    expect((await calculate({}, lem)).status).toBe(403);
    await ok(calculate());
    expect((await get('standard-costs', lem)).total).toBe(0);
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => calculate({ year: year + 1 })));
    expect(results.map(({ status }) => status).sort()).toEqual([204, 409, 409, 409, 409]);
  });
});

describe('laporan biaya Job', () => {
  let opan: SignedInUser;
  let job: string;
  const rows = async (key: string) => {
    const report = await get(`reports/${key}`, users.fina);
    return report.rows.map((row: unknown[]) =>
      Object.fromEntries(
        report.columns.map((column: { label: string }, index: number) => [
          column.label,
          row[index],
        ]),
      ),
    );
  };

  beforeEach(async () => {
    opan = await f.user('opan', ['PRODUCTION_OPERATOR'], ['PRT']);
    job = await make('jobs', jobBody({ itemId: item.LEMBAR, qty: '100' }), as.ppic);
    await approveJob(job);
    const { operations } = await get(`jobs/${job}/production`);
    await http(opan, 'post', `jobs/${job}/reports`, {
      operationId: operations[0].id,
      reportDate: DAY,
      shift: 1,
      qtyGood: '100',
      qtyReject: '0',
      machineHours: '1',
      labourHours: '2',
      notes: null,
      sideOutputs: [],
    }).expect(201);
  });

  it('membandingkan standar, estimasi, dan aktual', async () => {
    expect((await rows('biaya-job'))[0]).toMatchObject({
      'Masuk stok': '0',
      Standar: null,
      Estimasi: null,
      Aktual: '500000',
      'Aktual - estimasi': null,
      'Aktual per satuan': null,
    });
    await ok(calculate());
    await ok(calculate({ year: year + 1 }));
    const { version } = await get(`jobs/${job}`);
    await ok(
      http(users.gudang, 'post', `jobs/${job}/outputs`, {
        version,
        qty: '80',
        lotNo: null,
        locationId: loc['PRT-FG'],
        binId: null,
      }),
    );
    const list = await rows('biaya-job');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      Status: 'Berjalan',
      Rencana: '100',
      'Masuk stok': '80',
      Standar: '80625',
      Estimasi: '310625',
      Aktual: '500000',
      'Aktual - estimasi': '189375',
      'Aktual per satuan': '6250',
      Ditutup: null,
    });
    const detail = await rows('biaya-job-rinci');
    expect(
      detail.map((row: Record<string, string>) => [
        row['Jenis biaya'],
        row.Standar,
        row.Estimasi,
        row.Aktual,
      ]),
    ).toEqual([
      ['Kertas', '15000', '35000', '0'],
      ['Tenaga kerja', '9375', '39375', '50000'],
      ['Mesin', '50000', '210000', '400000'],
      ['Overhead', '6250', '26250', '50000'],
    ]);
    await http(as.ppic, 'get', 'reports/biaya-job').expect(403);
  });
});
