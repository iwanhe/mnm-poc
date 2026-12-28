import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { JournalService, type JournalLineInput } from '../src/modules/finance/journal.service.js';
import { engineering } from './support/projects.ts';
import { selling } from './support/sales.ts';
import { DAY, stockFixture, YEAR } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const s = selling(f);
const { http, item, loc, bu, users, balanceOf } = f;
const { as, make, ok, jobBody, approveJob } = s;
const get = (path: string, user = users.fina) => s.get(path, user);

let opan: SignedInUser;
let auditor: SignedInUser;
const pool: Record<string, string> = {};

const periodOf = (month: string) =>
  f.number(`select id::text as n from finance.fiscal_period where month = $1`, [`${month}-01`]);
const run = async (unit = 'PRT', month = `${YEAR}-03`, user = users.fina) =>
  http(user, 'post', `fiscal-periods/${await periodOf(month)}/month-end`, {
    businessUnitId: bu[unit],
  });
const view = async (unit = 'PRT', month = `${YEAR}-03`, user = users.fina) =>
  (await get(`fiscal-periods/${await periodOf(month)}/month-end`, user)).units.find(
    (row: { businessUnit: { code: string } }) => row.businessUnit.code === unit,
  );
const journal = (lines: JournalLineInput[], unit = 'PRT', journalDate = DAY) =>
  f.db().run(users.fina, (tx) =>
    f.service(JournalService).post(tx, users.fina, {
      journalDate,
      businessUnitId: bu[unit]!,
      description: 'Biaya bulan ini',
      source: { type: 'UJI', id: randomUUID() },
      lines,
    }),
  );
/** Biaya sebenarnya bulan itu, misalnya gaji dan penyusutan. */
const spend = (costType: string, amount: string, unit = 'PRT', date = DAY) =>
  journal(
    [
      { accountId: pool[costType]!, businessUnitId: bu[unit]!, debit: amount, credit: '0' },
      { accountId: f.account.AWAL!, businessUnitId: bu[unit]!, debit: '0', credit: amount },
    ],
    unit,
    date,
  );
const costs = async (unit?: string) =>
  (await view(unit)).costs.map((row: Record<string, string>) =>
    ['actual', 'absorbed', 'allocated', 'remaining'].map((key) => Number(row[key])),
  );

beforeEach(async () => {
  auditor = await f.user('audi', ['AUDITOR'], []);
  for (const [costType, code] of [
    ['MACHINE', 'SUSUT'],
    ['LABOUR', 'GAJI'],
    ['OVERHEAD', 'LISTRIK'],
  ] as const) {
    pool[costType] = await f.insert('finance.account', {
      code,
      name: code,
      type: 'EXPENSE',
      cost_pool: costType,
    });
  }
});

describe('biaya yang belum terserap', () => {
  let first: string;
  let second: string;

  const job = async (qty: string) => {
    const id = await make('jobs', jobBody({ itemId: item.LEMBAR, qty }), as.ppic);
    await approveJob(id);
    return id;
  };
  const report = async (id: string, machineHours: string, labourHours: string) => {
    const { operations } = await get(`jobs/${id}/production`, opan);
    return make(
      `jobs/${id}/reports`,
      {
        operationId: operations[0].id,
        reportDate: DAY,
        shift: 1,
        qtyGood: '0',
        qtyReject: '0',
        machineHours,
        labourHours,
        notes: null,
        sideOutputs: [],
      },
      opan,
    );
  };
  const use = async (jobId: string, qty: string) => {
    await f.receive('TINTA', '10', '1000');
    await f.post([
      { txnType: 'ISSUE', itemId: item.TINTA!, qty, locationId: loc['PRT-RM']!, jobId },
    ]);
  };
  const wip = () => Promise.all([first, second].map((id) => balanceOf('WIP', id)));

  /** Per jam: mesin 400.000, overhead 50.000, orang 25.000. */
  beforeEach(async () => {
    opan = await f.user('opan', ['PRODUCTION_OPERATOR'], ['PRT']);
    await s.boxRecipes();
    first = await job('100');
    second = await job('50');
  });

  it('dibagi menurut biaya jam sejenis, dan bisa diulang setelah ada biaya susulan', async () => {
    await report(first, '1', '2');
    await report(second, '3', '0');
    // Material tidak ikut menentukan bagian selama ada jam sejenis.
    await use(second, '1');
    await spend('MACHINE', '2000000');
    await spend('LABOUR', '80000');
    await spend('OVERHEAD', '100000');
    // Biaya BU dan bulan lain tidak ikut.
    await spend('LABOUR', '7777', 'LEM');
    await spend('LABOUR', '8888', 'PRT', `${YEAR}-04-01`);
    expect(await costs()).toEqual([
      [2000000, 1600000, 0, 400000],
      [80000, 50000, 0, 30000],
      [100000, 200000, 0, -100000],
    ]);
    expect((await view()).canRun).toBe(true);
    await ok(run());
    expect(await wip()).toEqual(['605000', '1576000']);
    expect(await balanceOf('SERAP')).toBe('-2180000');
    expect(await balanceOf('HPP')).toBe('0');
    const cost = await get(`jobs/${first}/cost`);
    expect(cost).toMatchObject({ actual: '605000.00', wip: '605000.00' });
    expect(await costs()).toEqual([
      [2000000, 1600000, 400000, 0],
      [80000, 50000, 30000, 0],
      [100000, 200000, -100000, 0],
    ]);

    const after = await view();
    expect(after).toMatchObject({ canRun: false, runs: [{ journals: [{}] }] });
    const posted = await get(`journals/${after.runs[0].journals[0].id}`);
    expect(posted).toMatchObject({ journalDate: `${YEAR}-03-31`, sourceType: 'COST_ALLOCATION' });
    expect((await run()).body.code).toBe('NOTHING_TO_POST');

    await spend('LABOUR', '40000');
    await ok(run());
    expect(await wip()).toEqual(['645000', '1576000']);
    expect((await view()).runs).toHaveLength(2);
  });

  it('laporan yang dibatalkan di bulan itu tidak ikut menerima', async () => {
    f.allowMismatch();
    const wrong = await report(second, '3', '0');
    const { journal_id: id } = (
      await f.query(`select journal_id from production.production_report where id = $1`, [wrong])
    ).rows[0];
    await f.db().run(users.fina, (tx) =>
      f.service(JournalService).reverse(tx, users.fina, id, {
        journalDate: DAY,
        description: 'Batal',
      }),
    );
    await spend('MACHINE', '700');
    await ok(run());
    expect(await balanceOf('HPP')).toBe('700');
    await report(first, '1', '0');
    await spend('MACHINE', '499300');
    await spend('OVERHEAD', '50000');
    expect((await costs())[0]).toEqual([500000, 400000, 700, 99300]);
    await ok(run());
    expect(await wip()).toEqual(['549300', '0']);
  });

  it('bagian Job yang sudah ditutup masuk HPP', async () => {
    await report(first, '1', '0');
    await report(second, '1', '0');
    await spend('MACHINE', '900000');
    await spend('OVERHEAD', '100000');
    await f.query(`update production.job set status = 'CLOSED' where id = $1`, [second]);
    await ok(run());
    expect(await wip()).toEqual(['500000', '450000']);
    expect(await balanceOf('HPP')).toBe('50000');
  });

  it('selama jam belum dicatat memakai nilai material, dan tanpa kegiatan masuk HPP', async () => {
    await use(first, '3');
    await use(second, '1');
    await spend('LABOUR', '1000.01');
    await ok(run());
    expect(await wip()).toEqual(['3750.01', '1250']);
    expect(await balanceOf('HPP')).toBe('0');

    await spend('LABOUR', '500', 'LEM');
    await ok(run('LEM'));
    expect(await balanceOf('HPP')).toBe('500');
  });

  it('ditolak bila biaya sebenarnya belum ada', async () => {
    await report(first, '0', '1');
    const { costs: rows } = await view();
    expect(rows[1].problem).toMatch(/Belum ada biaya tenaga kerja yang dicatat/);
    expect(rows[0].problem).toBeNull();
    expect((await run()).body.code).toBe('COST_POOL_INCOMPLETE');
    await f.query(`update finance.account set cost_pool = null where code = 'GAJI'`);
    expect((await run()).body.message).toMatch(/Belum ada akun untuk biaya tenaga kerja/);
    expect(await balanceOf('SERAP')).toBe('-25000');
  });

  it('dua proses bersamaan hanya membukukan sekali', async () => {
    await report(first, '1', '0');
    await spend('MACHINE', '500000');
    await spend('OVERHEAD', '50000');
    const results = await Promise.all([run(), run()]);
    expect(results.map(({ body, status }) => body.code ?? status).sort()).toEqual([
      204,
      'NOTHING_TO_POST',
    ]);
    expect((await wip())[0]).toBe('550000');
  });

  it('hanya Finance di BU itu, setelah bulannya lewat dan sebelum ditutup', async () => {
    await spend('LABOUR', '10');
    expect((await run('PRT', '2099-01')).status).toBe(404);
    const month = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 7);
    expect((await run('PRT', month)).body.code).toBe('PERIOD_NOT_READY');
    const other = await f.user('finlem', ['FINANCE'], ['LEM']);
    expect((await run('PRT', undefined, other)).status).toBe(403);
    expect(await view('PRT', undefined, other)).toBeUndefined();
    expect((await run('PRT', undefined, auditor)).status).toBe(403);
    expect((await view('PRT', undefined, auditor)).canRun).toBe(false);
    const viewer = await f.user('dirprt', ['DIRECTOR'], ['PRT']);
    expect((await view('PRT', undefined, viewer)).canRun).toBe(false);
    const both = await f.user('findir', ['FINANCE', 'DIRECTOR'], ['LEM']);
    expect((await view('PRT', undefined, both)).canRun).toBe(false);
    expect((await view()).canRun).toBe(true);
    await f.query(`update finance.fiscal_period set status = 'CLOSED' where month = $1`, [
      `${YEAR}-03-01`,
    ]);
    expect((await run()).body.code).toBe('PERIOD_NOT_READY');
    expect((await view()).canRun).toBe(false);
  });
});

describe('akun yang dibagi', () => {
  const save = async (id: string, content: object) => {
    const { rows } = await f.query('select version from finance.account where id = $1', [id]);
    return http(users.fina, 'put', `accounts/${id}`, {
      name: 'Akun',
      version: rows[0].version,
      ...content,
    });
  };

  it('hanya akun beban yang tidak menerima hasil pembagiannya', async () => {
    const account = (content: object) => http(users.fina, 'post', 'accounts', content);
    const body = { code: 'X1', name: 'X', costPool: 'LABOUR' };
    expect((await account({ ...body, type: 'ASSET' })).body.code).toBe('COST_POOL_TYPE');
    await ok(account({ ...body, type: 'EXPENSE' }));
    expect((await save(f.account.WIP!, { costPool: 'LABOUR' })).body.code).toBe('COST_POOL_TYPE');
    for (const code of ['SERAP', 'HPP', 'PROYEK']) {
      const response = await save(f.account[code]!, { costPool: 'MACHINE' });
      expect(response.body.code).toBe('COST_POOL_CIRCULAR');
    }
    const rule = { reasonCodeId: null, itemCategoryId: null, businessUnitId: bu.LEM };
    const circular = await http(users.fina, 'post', 'posting-rules', {
      ...rule,
      purpose: 'COGS',
      accountId: pool.LABOUR,
    });
    expect(circular.body.code).toBe('COST_POOL_CIRCULAR');
    await ok(save(pool.LABOUR!, {}));
    const listed = async () =>
      (await get('accounts?search=GAJI')).items.map((row: { costPool: string }) => row.costPool);
    await f.query(`update finance.account set name = 'GAJI' where id = $1`, [pool.LABOUR]);
    expect(await listed()).toEqual(['LABOUR']);
    await ok(save(pool.LABOUR!, { name: 'GAJI', costPool: null }));
    expect(await listed()).toEqual([null]);
  });
});

describe('pendapatan proyek', () => {
  const e = engineering(f, s);
  const { team, wbs, state } = e;

  const charge = (name: string, amount: string, date = DAY) =>
    journal(
      [
        {
          accountId: f.account.PROYEK!,
          businessUnitId: bu.ENG!,
          wbsId: wbs[name],
          projectCostType: 'SUBCON',
          debit: amount,
          credit: '0',
        },
        { accountId: f.account.AWAL!, businessUnitId: bu.ENG!, debit: '0', credit: amount },
      ],
      'ENG',
      date,
    );
  const estimate = async (potong: string, pasang: string) => {
    const { version } = await get(`projects/${state.project}`, team.pima);
    await ok(
      http(team.pima, 'put', `projects/${state.project}/estimate`, {
        version,
        lines: [
          { wbsId: wbs.Potong, remaining: potong },
          { wbsId: wbs.Pasang, remaining: pasang },
        ],
      }),
    );
  };
  const books = () =>
    Promise.all(['KONTRAK', 'PENDAPATAN', 'RUGIPROYEK', 'CADANGAN'].map((x) => balanceOf(x)));
  const row = async (month?: string) => (await view('ENG', month)).projects[0];

  /** Kontrak 10.000.000 dengan anggaran 6.000.000. */
  beforeEach(async () => {
    await e.budget([
      ['Potong', 'SUBCON', '3000000'],
      ['Pasang', 'SUBCON', '3000000'],
    ]);
  });

  it('diakui menurut biaya aktual dibagi EAC, tanpa sisa saat proyek ditutup', async () => {
    f.allowMismatch();
    await charge('Potong', '400000');
    expect(await row()).toMatchObject({
      project: { id: state.project },
      contractPrice: '10000000.00',
      actual: '400000.00',
      eac: '6000000.00',
      estimatedAt: null,
      completion: '6.67',
      revenueChange: '666666.67',
      provisionChange: '0.00',
    });
    await ok(run('ENG'));
    expect(await books()).toEqual(['666666.67', '-666666.67', '0', '0']);
    expect((await run('ENG')).body.code).toBe('NOTHING_TO_POST');

    // Biaya bulan berikutnya tidak dihitung di bulan ini.
    await charge('Pasang', '1600000', `${YEAR}-04-05`);
    expect((await row()).revenueChange).toBe('0.00');
    await estimate('2600000', '400000');
    expect((await row(`${YEAR}-04`)).revenueChange).toBe('3333333.33');
    await f.query(`update engineering.project set status = 'CLOSED'`);
    await ok(run('ENG', `${YEAR}-04`));
    expect((await books()).slice(0, 2)).toEqual(['10000000', '-10000000']);
    const { runs } = await view('ENG', `${YEAR}-04`);
    expect(await get(`journals/${runs[0].journals[0].id}`)).toMatchObject({
      sourceType: 'PROJECT_REVENUE',
      journalDate: `${YEAR}-04-30`,
    });
  });

  it('bulan yang menyusul tidak menggandakan bulan sesudahnya', async () => {
    f.allowMismatch();
    await charge('Potong', '600000');
    await ok(run('ENG', `${YEAR}-04`));
    expect((await row()).revenueChange).toBe('1000000.00');
    await ok(run('ENG'));
    expect((await row(`${YEAR}-04`)).revenueChange).toBe('-1000000.00');
    await ok(run('ENG', `${YEAR}-04`));
    expect((await books()).slice(0, 2)).toEqual(['1000000', '-1000000']);
  });

  it('tambahan nilai kontrak dihitung mulai bulan customer menerimanya', async () => {
    f.allowMismatch();
    await charge('Potong', '3000000');
    await ok(run('ENG'));
    expect((await books())[1]).toBe('-5000000');
    const added = await e.addition();
    // Lewat tengah malam di Jakarta, tetapi masih 31 Maret menurut UTC.
    await f.query(`update sales.quotation set responded_at = $2 where id = $1`, [
      added,
      `${YEAR}-03-31T18:00:00Z`,
    ]);
    expect(await row()).toMatchObject({ contractPrice: '10000000.00', revenueChange: '0.00' });
    expect(await row(`${YEAR}-04`)).toMatchObject({
      contractPrice: '12000000.00',
      revenueChange: '1000000.00',
    });
  });

  it('kerugian yang diperkirakan dicadangkan, lalu dilepas bila membaik', async () => {
    f.allowMismatch();
    await charge('Potong', '3000000');
    await estimate('6000000', '3000000');
    // EAC 12.000.000: rugi 2.000.000, dan 25% sudah tercermin.
    expect(await row()).toMatchObject({ completion: '25.00', provisionChange: '1500000.00' });
    await ok(run('ENG'));
    expect(await books()).toEqual(['2500000', '-2500000', '1500000', '-1500000']);
    await estimate('0', '3000000');
    await ok(run('ENG'));
    expect(await books()).toEqual(['5000000', '-5000000', '0', '0']);
  });

  it('biaya jam yang belum terserap menjadi biaya proyek sebelum pendapatannya dihitung', async () => {
    const las = await f.insert('production.work_center', {
      code: 'LAS',
      name: 'Las',
      business_unit_id: bu.ENG,
    });
    await f.insert('production.work_rate', {
      work_center_id: las,
      valid_from: '2020-01-01',
      machine_rate: '100000',
      labour_rate: '0',
      overhead_rate: '0',
      created_by: users.fina.userId,
    });
    await e.budget([
      ['Potong', 'MACHINE', '3000000'],
      ['Pasang', 'SUBCON', '3000000'],
    ]);
    const order = await make(
      'work-orders',
      {
        wbsId: wbs.Potong,
        type: 'FABRICATION',
        description: 'Rangka',
        startDate: '2026-12-10',
        endDate: '2027-01-31',
        operations: [{ name: 'Las', workCenterId: las, machineHours: '10', labourHours: '0' }],
        materials: [],
      },
      team.pima,
    );
    const { version, operations } = await get(`work-orders/${order}`, team.pima);
    await ok(http(team.pima, 'post', `work-orders/${order}/release`, { version }));
    await make(
      `work-orders/${order}/reports`,
      {
        operationId: operations[0].id,
        reportDate: DAY,
        machineHours: '4',
        labourHours: '0',
        notes: null,
      },
      team.pima,
    );
    await spend('MACHINE', '600000', 'ENG');
    await ok(run('ENG'));
    expect(await balanceOf('PROYEK')).toBe('600000');
    expect(await e.control('Potong', 'MACHINE')).toEqual([3000000, 600000, 0, 600000, 1800000]);
    expect((await books())[0]).toBe('1000000');
    const { blockers } = await get(`projects/${state.project}/forecast`);
    expect(blockers.join()).not.toMatch(/buku besar/);
    expect((await run('ENG')).body.code).toBe('NOTHING_TO_POST');
  });
});
