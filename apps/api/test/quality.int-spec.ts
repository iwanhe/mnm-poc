import { beforeEach, describe, expect, it } from 'vitest';
import { stockFixture } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const { http, item, loc, dept, users } = f;

/** Penguji. Pemutusnya `users.qc`, Supervisor QC. */
let uji: SignedInUser;
let lot: string;

const get = async (path: string, user = uji) => (await http(user, 'get', path).expect(200)).body;
const lotOf = () => get(`lots/${lot}`);
const qc = (user = uji) => get(`lots/${lot}/inspections`, user);
const ok = async (sending: Promise<{ status: number; body: unknown }>) => {
  const { status, body } = await sending;
  expect({ status, body }).toEqual({ status: 204, body: {} });
};

const parameter = (name: string, min: string | null, max: string | null) => ({
  name,
  unit: null,
  minValue: min,
  maxValue: max,
});
const specBody = (parameters: object[]) => ({ itemId: item.KERTAS, notes: null, parameters });
const saveSpec = (parameters: object[], user = users.qc) =>
  http(user, 'post', 'qc-specs', specBody(parameters));
/** Gramatur 78 sampai 82, suhu paling tinggi -5, dan warna dinilai dengan mata. */
const spec = () =>
  saveSpec([
    parameter('Gramatur', '78', '82'),
    parameter('Suhu', null, '-5'),
    parameter('Warna', null, null),
  ]);
const results = async (gram: string, more: { suhu?: string; warna?: boolean } = {}) => {
  const [a, b, c] = (await qc()).spec.parameters;
  return [
    { parameterId: a.id, value: gram, ok: null, note: null },
    { parameterId: b.id, value: more.suhu ?? '-5', ok: null, note: null },
    { parameterId: c.id, value: null, ok: more.warna ?? true, note: null },
  ];
};
const inspect = async (lines: object[], more: object = {}, user = uji) =>
  http(user, 'post', `lots/${lot}/inspections`, {
    version: (await lotOf()).version,
    notes: null,
    results: lines,
    sample: null,
    ...more,
  });
const general = (value: boolean) => [{ parameterId: null, value: null, ok: value, note: null }];
const decide = async (decision: string, note: string | null = null, user = users.qc) => {
  const [latest] = (await qc()).inspections;
  return http(user, 'post', `inspections/${latest.id}/decide`, {
    version: latest.version,
    decision,
    note,
  });
};

beforeEach(async () => {
  uji = await f.user('uji', ['QC'], ['PRT', 'LEM']);
  await f.receive('KERTAS', '100', '1000', { lotNo: 'L1' });
  lot = await f.number(`select id::text as n from inventory.item_lot where lot_no = 'L1'`);
});

describe('spesifikasi uji', () => {
  it('berversi, dan hasil uji lama tetap memakai batas saat itu', async () => {
    expect((await spec()).body.docNo).toMatch(/ v1$/);
    expect((await inspect(await results('80'))).status).toBe(201);
    expect((await saveSpec([parameter('Gramatur', '90', null)])).body.docNo).toMatch(/ v2$/);
    const { spec: current, inspections } = await qc();
    expect(current).toMatchObject({ versionNo: 2, parameters: [{ minValue: '90' }] });
    expect(inspections[0]).toMatchObject({
      specVersion: 1,
      results: [
        { name: 'Gramatur', minValue: '78', maxValue: '82', value: '80', ok: true },
        {},
        {},
      ],
    });
    const list = await get('qc-specs');
    expect(list).toMatchObject({ total: 1, items: [{ versionNo: 2 }] });
    expect((await get(`qc-specs/${list.items[0].id}`)).current).toBe(true);
    // Versi yang sudah dipakai tidak bisa diubah lewat database sekalipun.
    await expect(
      f.db().run(users.qc, (tx) => tx.qcSpecParameter.updateMany({ data: { maxValue: '99' } })),
    ).rejects.toThrow(/permission denied/);
  });

  it('menolak batas terbalik, parameter ganda, dan item bukan stok', async () => {
    expect((await saveSpec([parameter('A', '2', '1')])).body.code).toBe('LIMITS_INVALID');
    expect(
      (await saveSpec([parameter('A', '1', null), parameter('a', null, null)])).body.code,
    ).toBe('PARAMETER_DUPLICATE');
    const { body } = await http(users.qc, 'post', 'qc-specs', {
      ...specBody([parameter('A', null, null)]),
      itemId: item.JASA,
    });
    expect(body.code).toBe('ITEM_NOT_STOCKABLE');
  });
});

describe('hasil uji', () => {
  it('lot karantina yang memenuhi semua batas langsung lolos', async () => {
    await spec();
    expect((await qc()).commands).toEqual(['inspect']);
    expect((await qc(users.qc)).commands).toEqual(['change']);
    const { body } = await inspect(await results('82'));
    expect(body.docNo).toMatch(/^QC-PRT-\d{4}-0001$/);
    expect(await lotOf()).toMatchObject({
      qualityStatus: 'PASS',
      history: [{ oldStatus: 'QUARANTINE', newStatus: 'PASS', note: body.docNo }],
    });
    expect((await qc()).inspections).toMatchObject([
      { passed: true, decision: 'PASS', decidedBy: null },
    ]);
  });

  it.each([
    ['di atas batas', '82.000001', {}],
    ['di bawah batas', '77.9', {}],
    ['batas negatif', '80', { suhu: '-4' }],
    ['penilaian mata', '80', { warna: false }],
  ])('%s: ditahan sampai Supervisor QC memutuskan', async (_, gram, more) => {
    await spec();
    await inspect(await results(gram, more));
    expect((await lotOf()).qualityStatus).toBe('HOLD');
    expect(await qc()).toMatchObject({
      commands: [],
      inspections: [{ passed: false, decision: null }],
    });
    expect((await qc(users.qc)).commands).toEqual(['decide']);
    expect((await get('inspections?status=WAITING')).items).toMatchObject([
      { lotNo: 'L1', passed: false },
    ]);
    // Status tidak bisa diubah lewat jalan lain selama menunggu.
    const { version } = await lotOf();
    expect(
      (
        await http(users.qc, 'post', `lots/${lot}/status`, {
          version,
          status: 'PASS',
          note: null,
        })
      ).body.code,
    ).toBe('WRONG_STATUS');
    expect((await inspect(await results('80'))).body.code).toBe('WRONG_STATUS');

    expect((await decide('PASS')).body.code).toBe('NOTE_REQUIRED');
    expect((await decide('PASS_WITH_NOTE')).body.code).toBe('NOTE_REQUIRED');
    await ok(decide('PASS_WITH_NOTE', 'Masih layak untuk isi buku'));
    expect((await lotOf()).qualityStatus).toBe('PASS');
    expect((await qc()).inspections[0]).toMatchObject({
      decision: 'PASS_WITH_NOTE',
      decisionNote: 'Masih layak untuk isi buku',
      decidedBy: expect.any(String),
    });
    expect((await decide('REJECT')).body.code).toBe('WRONG_STATUS');
    expect((await get('inspections?status=WAITING')).total).toBe(0);
  });

  it.each([
    ['HOLD', 'HOLD'],
    ['REWORK', 'REWORK'],
    ['REJECT', 'REJECT'],
  ])('keputusan %s menjadi status %s', async (decision, status) => {
    await inspect(general(false));
    await ok(decide(decision));
    expect((await lotOf()).qualityStatus).toBe(status);
  });

  it('K-11: penguji tidak memutuskan lot yang ia uji, walau juga Supervisor QC', async () => {
    const both = await f.user('dua', ['QC', 'QC_SUPERVISOR'], ['PRT', 'LEM']);
    await inspect(general(false), {}, both);
    expect((await qc(both)).commands).toEqual([]);
    expect((await decide('PASS', 'Boleh', both)).body.code).toBe('INSPECTOR_CANNOT_DECIDE');
    await ok(decide('HOLD'));
    // Juga tidak lewat perubahan status langsung, setelah orang lain memutuskan.
    const { version } = await lotOf();
    const change = (user: SignedInUser) =>
      http(user, 'post', `lots/${lot}/status`, { version, status: 'PASS', note: null });
    expect((await change(both)).body.code).toBe('INSPECTOR_CANNOT_DECIDE');
    await ok(change(users.qc));
  });

  it('uji ulang setelah gagal tidak meloloskan dengan sendirinya', async () => {
    await inspect(general(false));
    await ok(decide('HOLD'));
    await inspect(general(true));
    expect((await lotOf()).qualityStatus).toBe('HOLD');
    expect((await qc()).inspections[0]).toMatchObject({ passed: true, decision: null });
    await ok(decide('PASS'));
    // Kembali karantina pun, riwayat gagalnya tetap berlaku.
    const { version } = await lotOf();
    await ok(
      http(users.qc, 'post', `lots/${lot}/status`, {
        version,
        status: 'QUARANTINE',
        note: null,
      }),
    );
    await inspect(general(true));
    expect((await lotOf()).qualityStatus).toBe('HOLD');
  });

  it('hasil harus lengkap dan sesuai spesifikasi', async () => {
    const code = async (lines: object[]) => (await inspect(lines)).body.code;
    expect(await code([...general(true), ...general(true)])).toBe('RESULTS_INVALID');
    expect(await code([{ ...general(true)[0], ok: null }])).toBe('RESULTS_INVALID');
    await spec();
    const full = await results('80');
    expect(await code(general(true))).toBe('RESULTS_INVALID');
    expect(await code(full.slice(1))).toBe('RESULTS_INVALID');
    expect(await code([...full, full[0]!])).toBe('RESULTS_INVALID');
    expect(await code([full[0]!, full[0]!, full[2]!])).toBe('RESULTS_INVALID');
    expect(await code([{ ...full[0]!, value: null, ok: true }, full[1]!, full[2]!])).toBe(
      'RESULTS_INVALID',
    );
    expect(await code([full[0]!, full[1]!, { ...full[2]!, ok: null }])).toBe('RESULTS_INVALID');
    expect((await lotOf()).qualityStatus).toBe('QUARANTINE');
  });

  it('lot yang ditahan tanpa uji pun tetap butuh keputusan', async () => {
    const { version } = await lotOf();
    await ok(http(users.qc, 'post', `lots/${lot}/status`, { version, status: 'HOLD', note: null }));
    await inspect(general(true));
    expect((await lotOf()).qualityStatus).toBe('HOLD');
  });

  it('penilaian penguji tidak menimpa hasil ukur', async () => {
    await spec();
    const lines = await results('90');
    await inspect([{ ...lines[0]!, ok: true }, lines[1]!, lines[2]!]);
    expect((await qc()).inspections[0]).toMatchObject({ passed: false });
  });

  it('hanya untuk QC yang bertugas di semua BU penyimpan lot', async () => {
    const prt = await f.user('ujiprt', ['QC'], ['PRT']);
    await f.receive('KERTAS', '1', '1000', { lotNo: 'L1', locationId: loc['LEM-RM'] });
    expect((await qc(prt)).commands).toEqual([]);
    expect((await inspect(general(true), {}, prt)).body.code).toBe('BU_FORBIDDEN');
    const lem = await f.user('ujieng', ['QC'], ['ENG']);
    await http(lem, 'get', `lots/${lot}/inspections`).expect(404);
  });
});

describe('sampel', () => {
  const sample = async (qty = '2') => {
    const { items } = await get(`stock-balances?itemId=${item.KERTAS}&search=L1`);
    return { sample: { balanceId: items[0].id, qty, departmentId: dept.PRT } };
  };

  it('penerimaan mengurangi stok dan dibebankan ke departemen QC', async () => {
    expect((await inspect(general(true), await sample())).body.code).toBe('DEPARTMENT_FORBIDDEN');
    await f.join(uji, 'PRT');
    expect((await inspect(general(true), await sample('101'))).body.code).toBe(
      'STOCK_INSUFFICIENT',
    );
    await f.receive('KERTAS', '5', '1000', { lotNo: 'L2' });
    const other = await f.number(
      `select b.id::text as n from inventory.stock_balance b
         join inventory.item_lot t on t.id = b.lot_id where t.lot_no = 'L2'`,
    );
    expect(
      (
        await inspect(general(true), {
          sample: { balanceId: other, qty: '1', departmentId: dept.PRT },
        })
      ).body.code,
    ).toBe('BALANCE_UNKNOWN');
    expect((await inspect(general(true), await sample())).status).toBe(201);
    expect(await f.onHand('KERTAS', 'PRT-RM')).toBe('103');
    expect((await qc()).inspections[0].sampleQty).toBe('2');
    expect(
      await f.number(
        `select sum(l.debit)::float8::text as n from finance.journal_line l
           join finance.account a on a.id = l.account_id
          where a.code = 'BEBAN' and l.department_id = $1`,
        [dept.PRT],
      ),
    ).toBe('2000');
    await f.expectReconciled();
  });

  it('hasil produksi tidak mengurangi stok', async () => {
    f.allowMismatch();
    await f.join(uji, 'PRT');
    await f.post([
      {
        txnType: 'PROD_RECEIPT',
        itemId: item.KERTAS!,
        qty: '1',
        unitCost: '1000',
        lotNo: 'L1',
        locationId: loc['PRT-RM']!,
      },
    ]);
    expect((await qc()).produced).toBe(true);
    expect((await inspect(general(true), await sample())).body.code).toBe('SAMPLE_NOT_ALLOWED');
  });
});
