import { beforeEach, describe, expect, it } from 'vitest';
import { stockFixture } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const { http, item, users, bu, other } = f;
const as = {} as Record<'ppic' | 'mgr' | 'mgr2' | 'mira', SignedInUser>;
let press: string;

const made = async (name: string, code: string) => {
  item[name] = await f.insert('mdm.item', {
    code,
    name: `Item ${name}`,
    item_category_id: other.plain,
    uom_id: other.kg,
    stockable: true,
    lot_control: false,
    cost_class: 'UNM',
  });
};

beforeEach(async () => {
  as.ppic = await f.user('ppic', ['PPIC'], ['PRT', 'LEM']);
  as.mgr = await f.user('mgr', ['PRODUCTION_MANAGER'], ['PRT', 'LEM']);
  as.mgr2 = await f.user('mgr2', ['PRODUCTION_MANAGER'], ['PRT']);
  as.mira = await f.user('mira', ['MASTER_DATA'], ['PRT', 'LEM', 'ENG']);
  await made('BOX', 'RM.BHN.0000000101');
  await made('LEMBAR', 'RM.BHN.0000000102');
  press = await center('CETAK-1');
});

const center = async (code: string, unit = 'PRT') =>
  f.insert('production.work_center', { code, name: code, business_unit_id: bu[unit] });

const material = (code: string, qty = '10', more: object = {}) => ({
  itemId: item[code],
  qty,
  scrapPct: '0',
  setupQty: '0',
  ...more,
});
const run = (more: object = {}) => ({
  name: 'Cetak',
  workCenterId: press,
  setupHours: '1',
  outputPerHour: '1000',
  workers: 2,
  subconPrice: null,
  ...more,
});
const vendor = (more: object = {}) => ({
  name: 'Laminasi',
  workCenterId: null,
  setupHours: '0',
  outputPerHour: null,
  workers: 0,
  subconPrice: '25',
  ...more,
});
const content = (more: object = {}) => ({
  outputQty: '1000',
  notes: null,
  materials: [material('TINTA')],
  byProducts: [],
  operations: [run()],
  ...more,
});
const recipe = (code: string, more: object = {}, unit = 'PRT') => ({
  itemId: item[code],
  businessUnitId: bu[unit],
  ...content(more),
});

const read = async (id: string, user = as.ppic) =>
  (await http(user, 'get', `recipe-versions/${id}`).expect(200)).body;
const make = async (code: string, more: object = {}): Promise<string> => {
  const response = await http(as.ppic, 'post', 'recipes', recipe(code, more));
  expect(response.body).toMatchObject({ id: expect.any(String) });
  return response.body.id;
};
const command = async (id: string, name: string, body: object = {}, user = as.ppic) =>
  http(user, 'post', `recipe-versions/${id}/${name}`, {
    version: (await read(id)).version,
    ...body,
  });
const save = async (id: string, more: object) =>
  http(as.ppic, 'put', `recipe-versions/${id}`, {
    ...content(more),
    version: (await read(id)).version,
  });
const activate = async (id: string) => {
  expect((await command(id, 'submit')).status).toBe(204);
  expect((await f.approve(id, as.mgr)).status).toBe(204);
};

describe('recipe', () => {
  it('menyimpan material, by-product, dan proses, lalu disetujui Manajer Produksi', async () => {
    const id = await make('BOX', {
      materials: [material('KERTAS', '10', { scrapPct: '2.5', setupQty: '3' }), material('TINTA')],
      byProducts: [{ itemId: item.OLI, qty: '1' }],
      operations: [run(), vendor()],
    });
    expect(await read(id)).toMatchObject({
      recipeNo: expect.stringMatching(/^RC-PRT-\d{4}-0001$/),
      versionNo: 1,
      status: 'DRAFT',
      outputQty: '1000',
      materials: [
        { item: { id: item.KERTAS }, qty: '10', scrapPct: '2.5', setupQty: '3' },
        { item: { id: item.TINTA } },
      ],
      byProducts: [{ item: { id: item.OLI }, qty: '1' }],
      operations: [
        { name: 'Cetak', workCenter: { code: 'CETAK-1' }, outputPerHour: '1000', workers: 2 },
        { name: 'Laminasi', workCenter: null, subconPrice: '25' },
      ],
      commands: ['update', 'submit'],
    });
    expect((await command(id, 'submit')).status).toBe(204);
    expect((await read(id)).commands).toEqual(['withdraw']);
    expect((await save(id, {})).body.code).toBe('WRONG_STATUS');
    expect((await http(as.ppic, 'get', 'approvals/inbox')).body).toEqual([]);
    expect((await f.approve(id, as.mgr)).status).toBe(204);
    expect(await read(id)).toMatchObject({ status: 'APPROVED', commands: ['revise'] });
    expect((await read(id, as.mgr)).commands).toEqual(['revise', 'retire']);
    const { body } = await http(as.ppic, 'get', 'recipes?search=box').expect(200);
    expect(body).toMatchObject({ total: 1, items: [{ approved: { id }, latest: { id } }] });
  });

  it('Manajer Produksi tidak bisa menyetujui recipe yang ia ajukan sendiri', async () => {
    const id = await make('BOX');
    expect((await command(id, 'submit', {}, as.mgr)).status).toBe(204);
    const { body } = await http(as.mgr, 'get', 'approvals/inbox').expect(200);
    expect(body).toEqual([]);
    expect((await f.approve(id, as.mgr2)).status).toBe(204);
  });

  it('versi baru menggantikan yang lama hanya setelah disetujui', async () => {
    const first = await make('BOX');
    expect((await command(first, 'revise')).body.code).toBe('WRONG_STATUS');
    await activate(first);
    const { body } = await command(first, 'revise');
    expect(body.docNo).toMatch(/ v2$/);
    expect(await read(body.id)).toMatchObject({
      versionNo: 2,
      status: 'DRAFT',
      materials: [{ item: { id: item.TINTA }, qty: '10' }],
      operations: [{ workCenter: { code: 'CETAK-1' }, setupHours: '1' }],
    });
    expect((await command(first, 'revise')).body.code).toBe('WRONG_STATUS');
    expect((await save(body.id, { materials: [material('TINTA', '12')] })).status).toBe(204);
    expect(await read(first)).toMatchObject({ status: 'APPROVED', materials: [{ qty: '10' }] });

    await activate(body.id);
    expect(await read(first)).toMatchObject({ status: 'OBSOLETE', commands: [] });
    expect(await read(body.id)).toMatchObject({
      status: 'APPROVED',
      versions: [
        { versionNo: 2, status: 'APPROVED' },
        { versionNo: 1, status: 'OBSOLETE' },
      ],
    });
  });

  it('versi yang ditolak bisa diperbaiki, dan yang berlaku bisa dihentikan dengan alasan', async () => {
    const id = await make('BOX');
    await command(id, 'submit');
    const { body } = await http(as.mgr, 'get', 'approvals/inbox').expect(200);
    await http(as.mgr, 'post', `approvals/steps/${body[0].stepId}/reject`, { reason: 'Kurang' });
    expect(await read(id)).toMatchObject({ status: 'REJECTED', commands: ['update', 'submit'] });
    expect((await save(id, {})).status).toBe(204);
    expect((await command(id, 'retire', { reason: 'x' }, as.mgr)).body.code).toBe('WRONG_STATUS');
    await activate(id);
    expect((await command(id, 'retire', { reason: 'x' })).status).toBe(403);
    expect((await command(id, 'retire', { reason: 'Mesin rusak' }, as.mgr)).status).toBe(204);
    expect(await read(id)).toMatchObject({ status: 'OBSOLETE', commands: ['revise'] });
  });

  it('isi versi yang sudah diajukan tidak bisa diubah walau lewat database', async () => {
    const id = await make('BOX');
    await activate(id);
    for (const table of ['recipe_component', 'recipe_operation']) {
      await expect(
        f.query(`delete from production.${table} where version_id = $1`, [id]),
      ).rejects.toThrow('sudah diajukan atau disetujui');
    }
    await expect(
      f.query(`update production.recipe_component set qty = 1 where version_id = $1`, [id]),
    ).rejects.toThrow('sudah diajukan atau disetujui');
  });

  it('satu item hanya punya satu recipe, juga saat dibuat bersamaan', async () => {
    const results = await Promise.all(
      Array.from({ length: 4 }, () => http(as.ppic, 'post', 'recipes', recipe('BOX'))),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409, 409, 409]);
    expect(results.find(({ status }) => status === 409)!.body.code).toBe('RECIPE_EXISTS');
  });

  it.each<[string, () => object, string]>([
    ['membuat dirinya sendiri', () => ({ materials: [material('BOX')] }), 'RECIPE_LOOP'],
    [
      'by-product dirinya sendiri',
      () => ({ byProducts: [{ itemId: item.BOX, qty: '1' }] }),
      'RECIPE_LOOP',
    ],
    ['material jasa', () => ({ materials: [material('JASA')] }), 'ITEM_NOT_STOCKABLE'],
    [
      'by-product jasa',
      () => ({ byProducts: [{ itemId: item.JASA, qty: '1' }] }),
      'ITEM_NOT_STOCKABLE',
    ],
    [
      'material ganda',
      () => ({ materials: [material('TINTA'), material('TINTA')] }),
      'ITEM_DUPLICATE',
    ],
    ['qty nol', () => ({ materials: [material('TINTA', '0')] }), 'MATERIAL_WITHOUT_QTY'],
    [
      'tanpa kecepatan',
      () => ({ operations: [run({ outputPerHour: null })] }),
      'OPERATION_INCOMPLETE',
    ],
    [
      'mesin dengan harga vendor',
      () => ({ operations: [run({ subconPrice: '1' })] }),
      'OPERATION_INCOMPLETE',
    ],
    [
      'vendor tanpa harga',
      () => ({ operations: [vendor({ subconPrice: null })] }),
      'OPERATION_INCOMPLETE',
    ],
    [
      'vendor dengan orang',
      () => ({ operations: [vendor({ workers: 1 })] }),
      'OPERATION_INCOMPLETE',
    ],
  ])('menolak %s', async (_, more, code) => {
    const { status, body } = await http(as.ppic, 'post', 'recipes', recipe('BOX', more()));
    expect({ status, code: body.code }).toEqual({ status: 400, code });
  });

  it('hanya menerima mesin aktif di BU-nya, dan BU yang memproduksi dengan recipe', async () => {
    const foreign = await center('CAMPUR-1', 'LEM');
    const post = async (body: object, user = as.ppic) =>
      (await http(user, 'post', 'recipes', body)).body.code;
    expect(await post(recipe('BOX', { operations: [run({ workCenterId: foreign })] }))).toBe(
      'WORK_CENTER_UNKNOWN',
    );
    await f.query('update production.work_center set active = false where id = $1', [press]);
    expect(await post(recipe('BOX'))).toBe('WORK_CENTER_UNKNOWN');
    const eng = await f.user('ppic-eng', ['PPIC'], ['ENG']);
    expect(await post(recipe('BOX', {}, 'ENG'), eng)).toBe('UNIT_WITHOUT_RECIPE');
    expect(await post(recipe('BOX', {}, 'PRT'), eng)).toBe('BU_FORBIDDEN');
  });

  it('recipe yang saling memakai ditolak, juga bila keduanya diajukan bersamaan', async () => {
    const box = await make('BOX', { materials: [material('LEMBAR')] });
    const sheet = await make('LEMBAR', { materials: [material('BOX')] });
    expect((await command(box, 'submit')).status).toBe(204);
    expect((await command(sheet, 'submit')).status).toBe(204);
    const results = await Promise.all([f.approve(box, as.mgr), f.approve(sheet, as.mgr2)]);
    expect(results.map(({ status }) => status).sort()).toEqual([204, 409]);
    expect(results.find(({ status }) => status === 409)!.body.code).toBe('RECIPE_LOOP');
  });

  it('dua recipe yang saling memakai tidak pernah sama-sama lolos dari approval bersamaan', async () => {
    const pairs: [string, string][] = [];
    for (let n = 0; n < 5; n++) {
      await made(`A${n}`, `RM.BHN.000000020${n}`);
      await made(`B${n}`, `RM.BHN.000000030${n}`);
      const a = await make(`A${n}`, { materials: [material(`B${n}`)] });
      const b = await make(`B${n}`, { materials: [material(`A${n}`)] });
      await command(a, 'submit');
      await command(b, 'submit');
      pairs.push([a, b]);
    }
    const steps = (await http(as.mgr, 'get', 'approvals/inbox')).body;
    const stepOf = (id: string) => steps.find((row: { docId: string }) => row.docId === id).stepId;
    for (const pair of pairs) {
      const results = await Promise.all(
        pair.map((id) => http(as.mgr, 'post', `approvals/steps/${stepOf(id)}/approve`, {})),
      );
      expect(results.map(({ status }) => status).sort()).toEqual([204, 409]);
    }
  });

  it('memeriksa ulang master saat diajukan, dan menolak perubahan dari BU lain', async () => {
    const id = await make('BOX');
    const lem = await f.user('ppic-lem', ['PPIC'], ['LEM']);
    for (const name of ['submit', 'revise', 'retire']) {
      const user =
        name === 'retire' ? await f.user('mgr-lem', ['PRODUCTION_MANAGER'], ['LEM']) : lem;
      const { body } = await command(id, name, name === 'retire' ? { reason: 'x' } : {}, user);
      expect(body.code).toBe('BU_FORBIDDEN');
    }
    await f.query('update production.work_center set active = false where id = $1', [press]);
    expect((await command(id, 'submit')).body.code).toBe('WORK_CENTER_UNKNOWN');
    const service = await http(as.ppic, 'post', 'recipes', recipe('JASA'));
    expect(service.body.code).toBe('ITEM_NOT_STOCKABLE');
  });

  it('recipe BU lain tidak ikut ditelusuri, karena barangnya diambil dari stok', async () => {
    const mixer = await center('MIXER', 'LEM');
    const lem = { operations: [run({ workCenterId: mixer })], materials: [material('LEMBAR')] };
    const glue = await http(as.ppic, 'post', 'recipes', recipe('BOX', lem, 'LEM'));
    await activate(glue.body.id);
    await activate(await make('LEMBAR', { materials: [material('BOX')] }));
    await made('LEM2', 'RM.BHN.0000000103');
    const other = await http(as.ppic, 'post', 'recipes', recipe('LEM2', lem, 'LEM'));
    expect(other.status).toBe(201);
  });

  it('recipe Lem satu tingkat, sedangkan Printing boleh bertingkat', async () => {
    const mixer = await center('MIXER', 'LEM');
    const lem = { operations: [run({ workCenterId: mixer })] };
    const { body } = await http(as.ppic, 'post', 'recipes', recipe('BOX', lem, 'LEM'));
    await activate(body.id);
    const nested = { ...lem, materials: [material('BOX')] };
    expect(
      (await http(as.ppic, 'post', 'recipes', recipe('LEMBAR', nested, 'LEM'))).body.code,
    ).toBe('SINGLE_LEVEL_ONLY');
    // Lem dari BU lain dibeli dari stok, jadi boleh menjadi material Printing.
    const id = await make('LEMBAR', { materials: [material('BOX')] });
    await activate(id);
  });

  it('hanya terbaca di BU user, dan Direktur membaca semua', async () => {
    const id = await make('BOX');
    const lem = await f.user('sales-lem', ['SALES'], ['LEM']);
    const dira = await f.user('dira', ['DIRECTOR']);
    await http(lem, 'get', `recipe-versions/${id}`).expect(404);
    expect((await http(lem, 'get', 'recipes')).body.total).toBe(0);
    expect((await http(dira, 'get', 'recipes')).body.total).toBe(1);
    expect((await read(id, dira)).commands).toEqual([]);
  });
});

describe('mesin dan tarif', () => {
  const rate = (validFrom: string, machineRate: string, more: object = {}) => ({
    workCenterId: press,
    validFrom,
    machineRate,
    labourRate: '20000',
    overheadRate: '5000',
    ...more,
  });
  const rates = async () => (await http(users.fina, 'get', 'work-rates').expect(200)).body.items;

  it('Master Data mengelola mesin di BU-nya', async () => {
    const body = { code: 'potong-1', name: 'Potong', businessUnitId: bu.PRT };
    await http(as.mira, 'post', 'work-centers', body).expect(204);
    expect((await http(as.mira, 'post', 'work-centers', body)).body.code).toBe('CODE_TAKEN');
    const prt = await f.user('mira-prt', ['MASTER_DATA'], ['PRT']);
    expect(
      (await http(prt, 'post', 'work-centers', { ...body, businessUnitId: bu.LEM })).body.code,
    ).toBe('BU_FORBIDDEN');
    const { items } = (await http(as.mira, 'get', 'work-centers?search=potong')).body;
    const lem = await f.user('mira-lem', ['MASTER_DATA'], ['LEM']);
    expect((await http(lem, 'get', 'work-centers')).body.total).toBe(0);
    expect(
      (await http(lem, 'put', `work-centers/${items[0].id}`, { name: 'x', version: 1 })).body.code,
    ).toBe('BU_FORBIDDEN');
    expect(items).toMatchObject([
      { code: 'POTONG-1', active: true, businessUnit: { code: 'PRT' } },
    ]);
    await http(as.mira, 'put', `work-centers/${items[0].id}`, { name: 'Pisau', version: 1 }).expect(
      204,
    );
    await make('BOX');
    expect(
      (await http(as.mira, 'put', `work-centers/${press}/active`, { version: 1, active: false }))
        .body.code,
    ).toBe('STILL_IN_USE');
    await http(as.mira, 'put', `work-centers/${items[0].id}/active`, {
      version: 2,
      active: false,
    }).expect(204);
  });

  it('tarif berlaku mulai tanggalnya, dan koreksi di tanggal yang sama menang', async () => {
    await http(users.fina, 'post', 'work-rates', rate('2020-01-01', '100000')).expect(204);
    await http(users.fina, 'post', 'work-rates', rate('2099-01-01', '300000')).expect(204);
    expect((await rates()).map((row: { current: boolean }) => row.current)).toEqual([false, true]);
    await http(users.fina, 'post', 'work-rates', rate('2020-01-01', '110000')).expect(204);
    expect(await rates()).toMatchObject([
      { machineRate: '300000', current: false },
      { machineRate: '110000', current: true, workCenter: { code: 'CETAK-1' } },
      { machineRate: '100000', current: false },
    ]);
    await expect(f.query('update production.work_rate set machine_rate = 1')).rejects.toThrow();
  });

  it('tarif ditolak untuk BU lain atau nilai yang tidak sah', async () => {
    const lem = await f.user('fina-lem', ['FINANCE'], ['LEM']);
    expect((await http(lem, 'post', 'work-rates', rate('2020-01-01', '1'))).body.code).toBe(
      'BU_FORBIDDEN',
    );
    await http(users.fina, 'post', 'work-rates', rate('2020-01-01', '1')).expect(204);
    expect((await http(lem, 'get', 'work-rates')).body).toEqual({ items: [], total: 0 });
    for (const machineRate of ['-1', '1.234', '']) {
      await http(users.fina, 'post', 'work-rates', rate('2020-01-01', machineRate)).expect(400);
    }
  });
});
