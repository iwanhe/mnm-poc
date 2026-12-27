import { beforeEach, describe, expect, it } from 'vitest';
import { selling } from './support/sales.ts';
import { stockFixture } from './support/stock-fixture.ts';

const f = stockFixture();
const s = selling(f);
const { http, item, users, other, bu } = f;
const { as, get, make, command, ok, inquiry, inquiryBody, estimate, quotationBody } = s;

const priced = async () => {
  await f.receive('TINTA', '100', '90000');
  await f.receive('KERTAS', '100', '50000', { lotNo: 'K1' });
};
const custom = { itemId: null, description: 'Jasa desain', qty: '2' };
const manual = { manualCost: '300', costNote: 'Dua hari kerja' };

describe('inquiry', () => {
  it('menurunkan BU dari tipe penjualan, dan satuan dari item', async () => {
    const { id } = await inquiry({
      lines: [
        { itemId: item.BOX, description: 'Kemasan', qty: '10', uomId: other.rim },
        { ...custom, uomId: other.rim },
      ],
    });
    expect(await get(`inquiries/${id}`)).toMatchObject({
      inquiryNo: expect.stringMatching(/^INQ-PRT-\d{4}-0001$/),
      status: 'OPEN',
      businessUnit: { id: bu.PRT },
      paymentTermId: other.term,
      summary: 'Kemasan, Jasa desain',
      lines: [
        { item: { id: item.BOX }, uom: { code: 'KG' }, estimable: false },
        { item: null, uom: { code: 'RIM' }, estimable: false },
      ],
      commands: ['update', 'close', 'quote'],
    });
  });

  it.each<[string, () => object, string]>([
    ['tipe aval', () => ({ salesType: '104' }), 'VALIDATION_FAILED'],
    ['tanpa satuan', () => ({ lines: [{ ...custom, uomId: null }] }), 'UOM_REQUIRED'],
    ['satuan asing', () => ({ lines: [{ ...custom, uomId: other.term }] }), 'UOM_UNKNOWN'],
    [
      'item asing',
      () => ({ lines: [{ ...custom, itemId: other.term, uomId: null }] }),
      'ITEM_UNKNOWN',
    ],
  ])('menolak %s', async (_, more, code) => {
    const { body } = await http(as.sela, 'post', 'inquiries', inquiryBody(more()));
    expect(body.code).toBe(code);
  });

  it('hanya untuk BU user, dan tidak bisa pindah BU', async () => {
    const lem = await f.user('sales-lem', ['SALES'], ['LEM']);
    expect((await http(lem, 'post', 'inquiries', inquiryBody())).body.code).toBe('BU_FORBIDDEN');
    const { id } = await inquiry();
    await http(lem, 'get', `inquiries/${id}`).expect(404);
    expect((await get('inquiries', lem)).total).toBe(0);
    const put = async (body: object, user = as.sela) =>
      http(user, 'put', `inquiries/${id}`, { ...inquiryBody(body), version: 1 });
    expect((await put({ salesType: '102' })).body.code).toBe('SALES_TYPE_UNIT_FIXED');
    expect((await put({}, lem)).body.code).toBe('BU_FORBIDDEN');
    expect((await put({ salesType: '201' })).status).toBe(204);
    expect((await get(`inquiries/${id}`)).salesType).toBe('201');
  });

  it('terkunci setelah dihitung, dan ditutup dengan alasan', async () => {
    await s.boxRecipes();
    await priced();
    const { id, line } = await inquiry();
    expect((await get(`inquiries/${id}`)).commands).toEqual([
      'update',
      'close',
      'estimate',
      'quote',
    ]);
    expect((await estimate(line)).status).toBe(201);
    const { body } = await http(as.sela, 'put', `inquiries/${id}`, {
      ...inquiryBody(),
      version: 1,
    });
    expect(body.code).toBe('WRONG_STATUS');
    // PPIC membaca inquiry untuk menyiapkan recipe, tanpa melihat biayanya.
    expect((await get(`inquiries/${id}`)).lines[0].estimates).toHaveLength(1);
    expect(await get(`inquiries/${id}`, as.ppic)).toMatchObject({
      lines: [{ estimates: [] }],
      quotations: [],
      commands: [],
    });

    await ok(command(`inquiries/${id}`, 'close', { reason: 'Customer batal' }));
    expect(await get(`inquiries/${id}`)).toMatchObject({
      status: 'CLOSED',
      closeReason: 'Customer batal',
      commands: [],
    });
    expect((await estimate(line)).body.code).toBe('WRONG_STATUS');
  });
});

describe('estimasi biaya', () => {
  beforeEach(async () => {
    await s.boxRecipes();
  });

  it('menguraikan recipe bertingkat dengan harga rata-rata dan tarif yang berlaku', async () => {
    await priced();
    const { id: inquiryId, line } = await inquiry();
    const { body } = await estimate(line);
    const detail = await get(`estimates/${body.id}`);
    expect(detail).toMatchObject({
      estimateNo: expect.stringMatching(/^ES-PRT-\d{4}-0001$/),
      inquiry: { id: inquiryId },
      item: { id: item.BOX },
      recipe: { docNo: expect.stringMatching(/ v1$/) },
      qty: '10000',
      totalCost: '2541812.5',
      unitCost: '254.18',
      totals: [
        { costType: 'PAPER', amount: '282000' },
        { costType: 'OTHER', amount: '900000' },
        { costType: 'LABOUR', amount: '205687.5' },
        { costType: 'MACHINE', amount: '757000' },
        { costType: 'SUBCON', amount: '250000' },
        { costType: 'OVERHEAD', amount: '147125' },
      ],
    });
    const cetak = detail.lines.filter(
      (row: { description: string }) => row.description === 'CETAK',
    );
    expect(cetak).toMatchObject([
      { costType: 'MACHINE', qty: '1.1425', unit: 'jam' },
      { costType: 'LABOUR', qty: '3.4275' },
      { costType: 'OVERHEAD', qty: '1.1425' },
    ]);
    // Barang setengah jadi tidak dihitung sebagai material, karena bahannya sudah dihitung.
    expect(JSON.stringify(detail.lines)).not.toContain('Item LEMBAR');
  });

  it('material tanpa harga harus diisi, dan isian tidak mengalahkan harga stok', async () => {
    await f.receive('TINTA', '100', '90000');
    const { line } = await inquiry();
    const missing = await estimate(line);
    expect(missing.body).toMatchObject({ code: 'MATERIAL_PRICE_MISSING' });
    expect(missing.body.message).toContain('RM.HVS.0000000001');
    expect(await get(`estimates/materials?inquiryLineId=${line}`)).toMatchObject([
      { item: { id: item.TINTA }, qty: '10', averageCost: '90000' },
      { item: { id: item.KERTAS }, qty: '5.64', averageCost: null },
    ]);
    const { body } = await estimate(line, {
      prices: [
        { itemId: item.KERTAS, unitPrice: '50000' },
        { itemId: item.TINTA, unitPrice: '1' },
      ],
    });
    expect(await get(`estimates/${body.id}`)).toMatchObject({
      totalCost: '2541812.5',
      lines: expect.arrayContaining([
        expect.objectContaining({ costType: 'PAPER', manualPrice: true }),
        expect.objectContaining({ costType: 'OTHER', manualPrice: false }),
      ]),
    });
  });

  it('memakai harga terakhir masuk bila stoknya kosong, dan hanya harga BU yang sama', async () => {
    await f.receive('TINTA', '10', '80000');
    await f.receive('TINTA', '10', '90000');
    await f.post([
      {
        txnType: 'MISC_OUT',
        itemId: item.TINTA!,
        qty: '20',
        locationId: f.loc['PRT-RM']!,
        reasonCodeId: f.reason.ADJ!,
      },
    ]);
    await f.receive('KERTAS', '10', '50000', { lotNo: 'L1', locationId: f.loc['LEM-RM']! });
    const { line } = await inquiry();
    expect(await get(`estimates/materials?inquiryLineId=${line}`)).toMatchObject([
      { averageCost: '90000' },
      { averageCost: null },
    ]);
  });

  it('versi recipe yang belum disetujui tidak ikut dihitung', async () => {
    await priced();
    const current = (await get('recipes?search=BOX', as.ppic)).items[0].approved.id;
    const { body } = await http(as.ppic, 'post', `recipe-versions/${current}/revise`);
    const draft = await get(`recipe-versions/${body.id}`, as.ppic);
    await ok(
      http(as.ppic, 'put', `recipe-versions/${body.id}`, {
        outputQty: '1',
        notes: null,
        materials: [s.material('TINTA', '9')],
        byProducts: [],
        operations: [s.operation('POTONG', '0', '1', 1)],
        version: draft.version,
      }),
    );
    // Dibuat lebih dulu di database, supaya urutan baris tidak menyembunyikan salah pilih.
    await f.query(`update production.recipe_version set status = 'OBSOLETE' where id = $1`, [
      current,
    ]);
    const { line } = await inquiry();
    expect((await estimate(line)).body.code).toBe('RECIPE_MISSING');
  });

  it('estimasi lama tidak berubah saat harga, tarif, atau recipe berubah', async () => {
    await priced();
    const { id, line } = await inquiry();
    const first = (await estimate(line)).body.id;
    await f.receive('TINTA', '100', '190000');
    await http(users.fina, 'post', 'work-rates', {
      workCenterId: s.center.CETAK,
      validFrom: '2020-01-01',
      machineRate: '500000',
      labourRate: '25000',
      overheadRate: '50000',
    }).expect(204);
    const second = (await estimate(line)).body.id;
    expect((await get(`estimates/${first}`)).totalCost).toBe('2541812.5');
    // Tinta rata-rata 140.000, dan mesin cetak naik 100.000 per jam.
    expect((await get(`estimates/${second}`)).totalCost).toBe('3156062.5');
    expect((await get(`inquiries/${id}`)).lines[0].estimates).toMatchObject([
      { id: second },
      { id: first },
    ]);
    await expect(f.query('update sales.estimate set total_cost = 0')).rejects.toThrow();
    await expect(f.query('delete from sales.estimate_line')).rejects.toThrow();
  });

  it('butuh kode item, recipe yang berlaku, dan tarif semua mesin', async () => {
    await priced();
    const free = await inquiry({ lines: [{ ...custom, uomId: other.kg }] });
    expect((await estimate(free.line)).body.code).toBe('ITEM_REQUIRED');
    const bought = await inquiry({
      lines: [{ itemId: item.OLI, description: 'Oli', qty: '1', uomId: null }],
    });
    expect((await estimate(bought.line)).body.code).toBe('RECIPE_MISSING');
    const { line } = await inquiry();
    const lem = await f.user('sales-lem', ['SALES'], ['LEM']);
    expect((await estimate(line, {}, lem)).status).toBe(404);
    expect((await estimate(line, {}, as.dira)).status).toBe(403);
    const id = (await estimate(line)).body.id;
    await http(lem, 'get', `estimates/${id}`).expect(404);
    const slow = await f.insert('production.work_center', {
      code: 'BARU',
      name: 'Baru',
      business_unit_id: bu.PRT,
    });
    await s.recipe(
      'OLI',
      '1',
      [s.material('TINTA', '1')],
      [{ ...s.operation('CETAK', '0', '1', 1), workCenterId: slow }],
    );
    const { body } = await estimate(bought.line);
    expect(body).toMatchObject({
      code: 'WORK_RATE_MISSING',
      message: expect.stringContaining('BARU'),
    });
  });
});

describe('quotation', () => {
  const quote = async (body: object, user = as.sela) =>
    (await http(user, 'post', 'quotations', body)).body;
  const free = async () => {
    const { id, line } = await inquiry({ lines: [{ ...custom, uomId: other.kg }] });
    return { inquiryId: id, ...quotationBody(line, manual) };
  };

  it('disetujui Direktur, dikirim, lalu diterima customer', async () => {
    await s.boxRecipes();
    await priced();
    const { id: inquiryId, line } = await inquiry();
    const estimateId = (await estimate(line)).body.id;
    const id = await make('quotations', { inquiryId, ...quotationBody(line, { estimateId }) });
    const year = String(new Date().getFullYear()).slice(2);
    expect(await get(`quotations/${id}`)).toMatchObject({
      quotationNo: `${year}3300000001`,
      status: 'DRAFT',
      salesType: '101',
      amount: '4000000',
      cost: '2541812.5',
      margin: '1458187.5',
      marginPct: '36.45',
      lines: [{ qty: '10000', unitPrice: '400', estimate: { id: estimateId }, costNote: null }],
      commands: ['update', 'submit', 'cancel'],
    });
    expect((await command(`quotations/${id}`, 'accept', { response: 'x' })).body.code).toBe(
      'WRONG_STATUS',
    );
    await ok(command(`quotations/${id}`, 'submit'));
    expect((await get(`quotations/${id}`)).commands).toEqual(['withdraw']);
    expect((await command(`quotations/${id}`, 'cancel')).body.code).toBe('WRONG_STATUS');
    const inbox = (await http(as.dira, 'get', 'approvals/inbox')).body;
    expect(inbox).toMatchObject([{ docId: id, amount: '4000000.00', totalLevels: 1 }]);
    await ok(f.approve(id, as.dira));
    expect(await get(`quotations/${id}`)).toMatchObject({
      status: 'SENT',
      commands: ['accept', 'decline', 'cancel'],
    });
    expect((await get(`inquiries/${inquiryId}`)).quotations).toMatchObject([{ id }]);
    expect((await get(`inquiries/${inquiryId}`, as.ppic)).quotations).toEqual([]);
    await expect(f.query('update sales.quotation_line set unit_price = 1')).rejects.toThrow(
      'sudah diajukan',
    );
    expect((await command(`inquiries/${inquiryId}`, 'close', { reason: 'x' })).body.code).toBe(
      'WRONG_STATUS',
    );
    await ok(command(`quotations/${id}`, 'accept', { response: 'Email 5 Januari' }));
    expect(await get(`quotations/${id}`)).toMatchObject({
      status: 'ACCEPTED',
      response: 'Email 5 Januari',
      respondedAt: expect.any(String),
      commands: ['order'],
    });
  });

  it('nilai kecil pun butuh Direktur, dan penolakan bisa diperbaiki', async () => {
    const body = await free();
    const id = await make('quotations', body);
    await ok(command(`quotations/${id}`, 'submit'));
    const [step] = (await http(as.dira, 'get', 'approvals/inbox')).body;
    await http(as.dira, 'post', `approvals/steps/${step.stepId}/reject`, { reason: 'Naikkan' });
    expect(await get(`quotations/${id}`)).toMatchObject({
      status: 'REJECTED',
      commands: ['update', 'submit', 'cancel'],
    });
    const { version } = await get(`quotations/${id}`);
    const { inquiryId: _, ...content } = body;
    const lines = [{ ...content.lines[0], unitPrice: '500' }];
    await ok(http(as.sela, 'put', `quotations/${id}`, { ...content, lines, version }));
    expect(await get(`quotations/${id}`)).toMatchObject({ amount: '1000', cost: '300' });
    await ok(command(`quotations/${id}`, 'submit'));
    const again = await get(`quotations/${id}`);
    const late = await http(as.sela, 'put', `quotations/${id}`, {
      ...content,
      version: again.version,
    });
    expect(late.body.code).toBe('WRONG_STATUS');
    await ok(http(as.sela, 'post', `quotations/${id}/withdraw`));
    await f.query(`update sales.quotation set valid_until = '2020-01-01' where id = $1`, [id]);
    expect((await command(`quotations/${id}`, 'submit')).body.code).toBe('QUOTATION_EXPIRED');
    await ok(command(`quotations/${id}`, 'cancel'));
    expect((await get(`quotations/${id}`)).status).toBe('CANCELLED');
    await ok(command(`inquiries/${body.inquiryId}`, 'close', { reason: 'Selesai' }));
  });

  it('customer bisa menolak, dan penawaran lewat masa berlaku tidak bisa diterima', async () => {
    const id = await make('quotations', await free());
    await ok(command(`quotations/${id}`, 'submit'));
    await ok(f.approve(id, as.dira));
    await f.query(`update sales.quotation set valid_until = '2020-01-01' where id = $1`, [id]);
    expect((await command(`quotations/${id}`, 'accept', { response: 'Ya' })).body.code).toBe(
      'QUOTATION_EXPIRED',
    );
    await ok(command(`quotations/${id}`, 'decline', { response: 'Terlalu mahal' }));
    expect((await get(`quotations/${id}`)).status).toBe('DECLINED');
    const late = { ...(await free()), validUntil: '2020-01-01' };
    expect((await quote(late)).code).toBe('QUOTATION_EXPIRED');
  });

  it('biaya wajib punya dasar: estimasi bila ada recipe, isian sendiri bila tidak', async () => {
    await s.boxRecipes();
    await priced();
    const { id: inquiryId, line } = await inquiry();
    const mine = (await estimate(line)).body.id;
    const elsewhere = await inquiry();
    const foreign = (await estimate(elsewhere.line)).body.id;
    const post = (more: object) => quote({ inquiryId, ...quotationBody(line, more) });
    expect((await post(manual)).code).toBe('ESTIMATE_REQUIRED');
    expect((await post({ estimateId: foreign })).code).toBe('ESTIMATE_UNKNOWN');
    expect((await post({ estimateId: mine, ...manual })).code).toBe('COST_AMBIGUOUS');
    expect(
      (await quote({ inquiryId, ...quotationBody(elsewhere.line, { estimateId: foreign }) })).code,
    ).toBe('LINE_UNKNOWN');
    const base = await free();
    const [only] = base.lines;
    expect((await quote({ ...base, lines: [{ ...only, manualCost: null }] })).code).toBe(
      'COST_REQUIRED',
    );
    expect((await quote({ ...base, lines: [{ ...only, costNote: null }] })).code).toBe(
      'COST_REQUIRED',
    );
    expect((await quote({ ...base, lines: [only, only] })).code).toBe('LINE_DUPLICATE');
  });

  it('nomor urut quotation satu untuk semua BU, juga saat dibuat bersamaan', async () => {
    const lem = await inquiry({ salesType: '102', lines: [{ ...custom, uomId: other.kg }] });
    const bodies = [
      { inquiryId: lem.id, ...quotationBody(lem.line, manual) },
      await free(),
      await free(),
    ];
    const numbers = await Promise.all(bodies.map(async (body) => (await quote(body)).docNo));
    expect(numbers.map((no) => no.slice(-5)).sort()).toEqual(['00001', '00002', '00003']);
    expect(numbers.every((no) => /^\d{12}$/.test(no))).toBe(true);
  });

  it('tidak terbaca Produksi atau BU lain, dan Direktur di luar BU tidak bisa menyetujui', async () => {
    const id = await make('quotations', await free());
    const lem = await f.user('sales-lem', ['SALES'], ['LEM']);
    await http(as.ppic, 'get', `quotations/${id}`).expect(403);
    await http(lem, 'get', `quotations/${id}`).expect(404);
    expect((await get('quotations', lem)).total).toBe(0);
    expect((await get('quotations')).total).toBe(1);
    expect((await http(lem, 'post', `quotations/${id}/submit`, { version: 1 })).body.code).toBe(
      'BU_FORBIDDEN',
    );
    expect((await quote(await free(), lem)).code).toBe('BU_FORBIDDEN');
    await ok(command(`quotations/${id}`, 'submit'));
    const other = await f.user('dira-lem', ['DIRECTOR'], ['LEM']);
    expect((await http(other, 'get', 'approvals/inbox')).body).toEqual([]);
    expect((await get(`quotations/${id}`, other)).decidableStepId).toBeNull();
  });
});
