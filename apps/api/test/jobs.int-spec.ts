import { beforeEach, describe, expect, it } from 'vitest';
import { selling } from './support/sales.ts';
import { stockFixture } from './support/stock-fixture.ts';

const f = stockFixture();
const s = selling(f);
const { http, item, loc } = f;
const { as, get, make, command, ok, confirmedOrder, jobBody, approveJob } = s;

const post = async (body: object, user = as.ppic) => (await http(user, 'post', 'jobs', body)).body;
const jobOf = (id: string, user = as.ppic) => get(`jobs/${id}`, user);
const save = async (id: string, more: object, user = as.ppic) => {
  const {
    source: _a,
    sourceLineId: _b,
    itemId: _c,
    ...rest
  } = jobBody(more) as Record<string, unknown>;
  return http(user, 'put', `jobs/${id}`, { ...rest, version: (await jobOf(id)).version });
};
const fromOrder = (line: string, more: object = {}) =>
  jobBody({ source: 'SALES_ORDER', sourceLineId: line, ...more });

let recipes: { BOX: string; LEMBAR: string };
beforeEach(async () => {
  recipes = await s.boxRecipes();
});

describe('Job Order', () => {
  it('dari Sales Order sampai disetujui, beserta Job turunannya', async () => {
    const order = await confirmedOrder();
    expect((await get(`sales-orders/${order.id}`, as.ppic)).commands).toEqual(['job']);
    const id = await make('jobs', fromOrder(order.line), as.ppic);
    const year = String(new Date().getFullYear()).slice(2);
    expect(await jobOf(id)).toMatchObject({
      jobNo: `${year}23310001`,
      type: 'REGULAR',
      status: 'DRAFT',
      customer: 'Customer',
      salesOrder: { id: order.id },
      recipe: { id: recipes.BOX },
      materials: [
        { item: { id: item.LEMBAR }, qtyRequired: '2570', made: true, madeBy: null },
        { item: { id: item.TINTA }, qtyRequired: '10', made: false },
      ],
      operations: [
        { name: 'POTONG', machineHours: '3', labourHours: '6' },
        { name: 'Laminasi', workCenter: null, machineHours: '0' },
      ],
      children: [],
      commands: ['update', 'submit', 'cancel'],
    });
    await ok(command(`jobs/${id}`, 'submit', {}, as.ppic));
    expect((await jobOf(id)).commands).toEqual(['withdraw']);
    expect((await save(id, {})).body.code).toBe('WRONG_STATUS');
    expect((await command(`jobs/${id}`, 'cancel', { reason: 'x' }, as.ppic)).body.code).toBe(
      'WRONG_STATUS',
    );
    await ok(f.approve(id, as.mgr));

    const job = await jobOf(id);
    const [child] = job.children;
    expect(job).toMatchObject({
      status: 'APPROVED',
      children: [{ item: { id: item.LEMBAR }, qty: '2570', status: 'APPROVED' }],
      materials: [{ madeBy: { id: child.id } }, { madeBy: null, made: false }],
      commands: ['cancel'],
    });
    expect(await jobOf(child.id)).toMatchObject({
      type: 'REGULAR',
      parent: { id, docNo: job.jobNo },
      customer: null,
      materials: [{ item: { id: item.KERTAS }, qtyRequired: '5.64', made: false }],
      operations: [{ machineHours: '1.1425', labourHours: '3.4275' }],
      commands: [],
    });
    expect((await get(`sales-orders/${order.id}`)).lines[0].jobs).toMatchObject([
      { id, qty: '10000', status: 'APPROVED' },
    ]);
  });

  it('recipe tiga tingkat membuat Job turunan yang saling terhubung', async () => {
    await s.recipe('OLI', '1', [s.material('BOX', '2')], [s.operation('POTONG', '0', '10', 1)]);
    const id = await make('jobs', jobBody({ itemId: item.OLI, qty: '5' }), as.ppic);
    await approveJob(id);
    const top = await jobOf(id);
    expect(top.children).toMatchObject([{ item: { id: item.BOX }, qty: '10' }]);
    const box = await jobOf(top.children[0].id);
    expect(box).toMatchObject({
      parent: { id },
      children: [{ item: { id: item.LEMBAR } }],
      materials: [{ madeBy: { id: box.children[0].id } }, { madeBy: null }],
    });
    const cancel = (jobId: string) =>
      command(`jobs/${jobId}`, 'cancel', { reason: 'Batal' }, as.ppic);
    expect((await cancel(box.id)).body.message).toContain('Job induknya');
    const leaf = box.children[0].id;
    const setLeaf = (status: string) =>
      f.query('update production.job set status = $1 where id = $2', [status, leaf]);
    await setLeaf('IN_PROGRESS');
    expect((await cancel(id)).body.message).toContain('sudah berjalan');
    await setLeaf('APPROVED');
    await ok(cancel(id));
    expect((await jobOf(leaf)).status).toBe('CANCELLED');
  });

  it('qty Job tidak melebihi Sales Order dan toleransinya, juga saat bersamaan', async () => {
    const order = await confirmedOrder('100', { overPct: '10' });
    const body = fromOrder(order.line, { qty: '30' });
    const results = await Promise.all(
      Array.from({ length: 6 }, () => http(as.ppic, 'post', 'jobs', body)),
    );
    expect(results.filter(({ status }) => status === 201)).toHaveLength(3);
    const ids = results.filter(({ status }) => status === 201).map((r) => r.body.id);
    expect((await post(fromOrder(order.line, { qty: '20.000001' }))).code).toBe('JOB_EXCEEDS');
    expect((await save(ids[0], { qty: '50.000001' })).body.code).toBe('JOB_EXCEEDS');
    await ok(save(ids[0], { qty: '50' }));
    expect(await jobOf(ids[0])).toMatchObject({
      qty: '50',
      materials: [{ qtyRequired: '32.75' }, { qtyRequired: '0.05' }],
    });
    await ok(command(`jobs/${ids[1]}`, 'cancel', { reason: 'Gabung' }, as.ppic));
    expect((await post(fromOrder(order.line, { qty: '30' }))).id).toBeDefined();
  });

  it('Sales Order harus dikonfirmasi, dan tidak bisa dibatalkan selama punya Job', async () => {
    const price = await s.approvedPrice('PRICE_LIST', [s.priceLine('BOX', '400')]);
    const draft = await make(
      'sales-orders',
      s.orderBody('PRICE_LIST', null, [s.orderLine(price.line, '10')]),
    );
    const { lines } = await get(`sales-orders/${draft}`);
    expect((await post(fromOrder(lines[0].id, { qty: '1' }))).code).toBe('WRONG_STATUS');
    await ok(command(`sales-orders/${draft}`, 'confirm'));
    const id = await make('jobs', fromOrder(lines[0].id, { qty: '1' }), as.ppic);
    expect((await command(`sales-orders/${draft}`, 'cancel', { reason: 'x' })).body.code).toBe(
      'WRONG_STATUS',
    );
    await ok(command(`jobs/${id}`, 'cancel', { reason: 'Batal' }, as.ppic));
    await ok(command(`sales-orders/${draft}`, 'cancel', { reason: 'Batal' }));
  });

  it('proof dibuat dari quotation yang disetujui, sebelum ada PO customer', async () => {
    await f.receive('TINTA', '100', '90000');
    await f.receive('KERTAS', '100', '50000', { lotNo: 'K1' });
    const source = await s.inquiry();
    const estimateId = (await s.estimate(source.line)).body.id;
    const quotation = await make('quotations', {
      inquiryId: source.id,
      ...s.quotationBody(source.line, { estimateId }),
    });
    const line = (await get(`quotations/${quotation}`)).lines[0].id;
    const body = jobBody({ source: 'PROOF', sourceLineId: line, qty: '5' });
    expect((await post(body)).code).toBe('WRONG_STATUS');
    await ok(command(`quotations/${quotation}`, 'submit'));
    await ok(f.approve(quotation, as.dira));
    const lem = await f.user('ppic-lem', ['PPIC'], ['LEM']);
    expect((await post(body, lem)).code).toBe('BU_FORBIDDEN');
    const id = await make('jobs', body, as.ppic);
    await approveJob(id);
    expect(await jobOf(id)).toMatchObject({
      type: 'PROOF',
      customer: 'Customer',
      quotation: { id: quotation },
      children: [{ status: 'APPROVED' }],
    });
  });

  it('jasa dari tipe 2xx, dan kebutuhan sendiri tanpa Sales Order', async () => {
    const order = await confirmedOrder('10', {}, { salesType: '201' });
    const service = await make('jobs', fromOrder(order.line, { qty: '10' }), as.sela);
    expect((await jobOf(service)).type).toBe('SERVICE');
    const trial = await make('jobs', jobBody({ source: 'TRIAL', itemId: item.BOX }), as.ppic);
    expect(await jobOf(trial)).toMatchObject({ type: 'TRIAL', customer: null, salesOrder: null });
  });

  it('pengajuan memakai recipe terbaru, dan approval menolak recipe yang sudah diganti', async () => {
    const id = await make('jobs', jobBody({ itemId: item.BOX, qty: '1000' }), as.ppic);
    const replace = async (from: string) => {
      const { body } = await http(as.ppic, 'post', `recipe-versions/${from}/revise`);
      const { version } = await get(`recipe-versions/${body.id}`, as.ppic);
      await ok(
        http(as.ppic, 'put', `recipe-versions/${body.id}`, {
          outputQty: '1000',
          notes: null,
          materials: [s.material('TINTA', '7')],
          byProducts: [],
          operations: [s.operation('POTONG', '0', '1000', 1)],
          version,
        }),
      );
      await ok(command(`recipe-versions/${body.id}`, 'submit', {}, as.ppic));
      await ok(f.approve(body.id, as.mgr));
      return body.id;
    };
    const second = await replace(recipes.BOX);
    await ok(command(`jobs/${id}`, 'submit', {}, as.ppic));
    expect(await jobOf(id)).toMatchObject({
      recipe: { id: second },
      materials: [{ item: { id: item.TINTA }, qtyRequired: '7' }],
    });
    await replace(second);
    expect((await f.approve(id, as.mgr)).body.code).toBe('RECIPE_CHANGED');
  });

  it('pengaju tidak bisa menyetujui, dan Sales tetap butuh Manajer Produksi', async () => {
    const both = await f.user('rangkap', ['PPIC', 'PRODUCTION_MANAGER'], ['PRT']);
    const id = await make('jobs', jobBody({ itemId: item.BOX }), both);
    await ok(command(`jobs/${id}`, 'submit', {}, both));
    expect((await http(both, 'get', 'approvals/inbox')).body).toEqual([]);
    expect((await get(`jobs/${id}`, as.mgr)).decidableStepId).toEqual(expect.any(String));
  });

  it.each<[string, () => object, string]>([
    ['item tanpa recipe', () => ({ itemId: item.TINTA }), 'RECIPE_MISSING'],
    ['tanpa item', () => ({}), 'ITEM_REQUIRED'],
    ['tanpa baris SO', () => ({ source: 'SALES_ORDER' }), 'SOURCE_REQUIRED'],
    ['tanpa baris quotation', () => ({ source: 'PROOF' }), 'SOURCE_REQUIRED'],
    [
      'lokasi bukan staging',
      () => ({ itemId: item.BOX, locationId: loc['PRT-RM'] }),
      'LOCATION_UNKNOWN',
    ],
    ['rework langsung', () => ({ itemId: item.BOX, source: 'REWORK' }), 'VALIDATION_FAILED'],
  ])('menolak %s', async (_, more, code) => {
    expect((await post(jobBody(more()))).code).toBe(code);
  });

  it('lokasi butuh kode IO dan tidak bisa diganti', async () => {
    const id = await make('jobs', jobBody({ itemId: item.BOX }), as.ppic);
    const other = await f.insert('mdm.location', {
      code: 'PRT-W2',
      name: 'Staging 2',
      warehouse_id: f.other['WH-PRT'],
      type: 'WIP_STAGING',
    });
    expect((await save(id, { locationId: other })).body.code).toBe('LOCATION_FIXED');
    expect((await post(jobBody({ itemId: item.BOX, locationId: other }))).code).toBe(
      'IO_CODE_MISSING',
    );
  });

  it('hanya untuk BU user', async () => {
    const id = await make('jobs', jobBody({ itemId: item.BOX }), as.ppic);
    const lem = await f.user('ppic-lem', ['PPIC'], ['LEM']);
    await http(lem, 'get', `jobs/${id}`).expect(404);
    expect((await get('jobs', lem)).total).toBe(0);
    expect((await get('jobs?type=INTERNAL', as.ppic)).total).toBe(1);
    expect((await post(jobBody({ itemId: item.BOX }), lem)).code).toBe('BU_FORBIDDEN');
    const order = await confirmedOrder('10');
    const elsewhere = { qty: '1', locationId: loc['LEM-WIP_STAGING'] };
    expect((await post(fromOrder(order.line, elsewhere))).code).toBe('LOCATION_UNKNOWN');
    expect((await post(fromOrder(order.line, { qty: '1' }), lem)).code).toBe('BU_FORBIDDEN');
    expect((await http(lem, 'post', `jobs/${id}/submit`, { version: 1 })).body.code).toBe(
      'BU_FORBIDDEN',
    );
    expect((await get(`jobs/${id}`, f.users.gudang)).commands).toEqual([]);
  });
});
