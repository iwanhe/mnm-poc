import { beforeEach, describe, expect, it } from 'vitest';
import { selling } from './support/sales.ts';
import { stockFixture } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const s = selling(f);
const { http, item, other, users } = f;
const { as, get, make, ok, accepted } = s;

let pima: SignedInUser;
let enma: SignedInUser;
let quotation: { id: string; line: string };
let project: string;

const quoted = (more: object = {}) =>
  accepted(
    { unitPrice: '1000000', manualCost: '7000000', costNote: 'Taksiran' },
    { salesType: '103', ...more },
  );
const body = (more: object = {}) => ({
  quotationId: quotation.id,
  name: 'Rangka gudang',
  contractNo: 'KONTRAK-7',
  contractDate: '2026-12-01',
  retentionPct: '5',
  maintenanceMonths: 6,
  startDate: '2026-12-10',
  endDate: '2027-06-30',
  notes: null,
  ...more,
});
const send = async (path: string, more: object = {}, user = pima) =>
  http(user, 'post', `projects/${project}/${path}`, {
    version: (await detail()).version,
    ...more,
  });
const detail = (user = users.fina, id = project) => get(`projects/${id}`, user);
const wbs = async (name: string, parentId: string | null = null) => {
  await ok(http(pima, 'post', `projects/${project}/wbs`, { parentId, name }));
  return (await detail()).wbs.find((row: { name: string }) => row.name === name).id as string;
};
const codes = async () =>
  (await detail()).wbs.map((row: { code: string; name: string }) => `${row.code} ${row.name}`);
const budgetOf = (id: string, user = pima) => get(`project-budgets/${id}`, user);
const newBudget = (reason = 'Awal') => make(`projects/${project}/budgets`, { reason }, pima);
const save = async (id: string, lines: object[], reason = 'Awal') =>
  http(pima, 'put', `project-budgets/${id}`, {
    version: (await budgetOf(id)).version,
    reason,
    lines,
  });
const act = async (id: string, name: string, user = pima) =>
  http(user, 'post', `project-budgets/${id}/${name}`, { version: (await budgetOf(id)).version });
const line = (wbsId: string, costType: string, amount: string) => ({ wbsId, costType, amount });
/** Anggaran yang disetujui dua level. */
const approved = async (lines: object[], reason?: string) => {
  const id = await newBudget(reason);
  await ok(save(id, lines, reason));
  await ok(act(id, 'submit'));
  await ok(f.approve(id, enma));
  await ok(f.approve(id, as.dira));
  return id;
};

beforeEach(async () => {
  pima = await f.user('pima', ['PROJECT_MANAGER'], ['ENG']);
  enma = await f.user('enma', ['ENGINEERING_MANAGER'], ['ENG']);
  quotation = await quoted();
  project = await make('projects', body(), pima);
});

describe('proyek dari quotation', () => {
  it('memakai customer, termin, dan nilai quotation yang diterima', async () => {
    expect(await detail()).toMatchObject({
      projectNo: expect.stringMatching(/^PRJ-ENG-\d{4}-0001$/),
      status: 'PLANNING',
      customer: { id: other.customer },
      paymentTerm: { id: other.term },
      contractValue: '10000000.00',
      retentionPct: '5',
      maintenanceMonths: 6,
      budget: null,
      commands: [],
    });
    expect((await detail(pima)).commands).toEqual(['update', 'plan', 'cancel']);
    // Gudang bekerja untuk proyek tanpa melihat nilainya.
    const gudang = await f.user('gudeng', ['WAREHOUSE'], ['ENG']);
    expect((await detail(gudang)).contractValue).toBeNull();
    expect((await get('projects', gudang)).items[0].contractValue).toBeNull();
    const { project: used, commands } = await get(`quotations/${quotation.id}`);
    expect(used.id).toBe(project);
    expect(commands).not.toContain('order');
  });

  it('satu quotation hanya untuk satu proyek atau SO', async () => {
    expect((await http(pima, 'post', 'projects', body())).body.code).toBe('WRONG_STATUS');
    const order = (id: string, priceLineId: string) =>
      http(as.sela, 'post', 'sales-orders', {
        ...s.orderBody('QUOTATION', id, [s.orderLine(priceLineId, '1')]),
      });
    expect((await order(quotation.id, quotation.line)).body.message).toContain('proyek');
    const second = await quoted();
    expect((await get('projects/sources', pima)).map((row: { id: string }) => row.id)).toEqual([
      second.id,
    ]);
    expect((await order(second.id, second.line)).status).toBe(201);
    expect(await get('projects/sources', pima)).toEqual([]);
    expect(
      (await http(pima, 'post', 'projects', body({ quotationId: second.id }))).body.message,
    ).toContain('sudah dipakai');
    // Setelah batal, quotation-nya bisa dipakai lagi.
    await ok(send('cancel', { reason: 'Salah pilih' }));
    const results = await Promise.all([1, 2, 3].map(() => http(pima, 'post', 'projects', body())));
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409, 409]);
  });

  it('hanya Engineering, oleh Manajer Proyek di BU-nya', async () => {
    const printing = await accepted();
    const both = await f.user('pmall', ['PROJECT_MANAGER'], ['ENG', 'PRT']);
    expect(
      (await http(both, 'post', 'projects', body({ quotationId: printing.id }))).body.code,
    ).toBe('NOT_ENGINEERING');
    const prt = await f.user('pmprt', ['PROJECT_MANAGER'], ['PRT']);
    await http(prt, 'post', `projects/${project}/wbs`, { parentId: null, name: 'X' }).expect(403);
    await http(prt, 'get', `projects/${project}`).expect(404);
    // Quotation yang belum dijawab customer.
    const source = await s.inquiry({
      salesType: '103',
      lines: [{ itemId: null, description: 'Jasa desain', qty: '10', uomId: other.kg }],
    });
    const draft = await make('quotations', {
      inquiryId: source.id,
      ...s.quotationBody(source.line, {
        unitPrice: '1000000',
        manualCost: '7000000',
        costNote: 'Taksiran',
      }),
    });
    expect((await http(pima, 'post', 'projects', body({ quotationId: draft }))).body.code).toBe(
      'WRONG_STATUS',
    );
    const open = await quoted();
    expect((await http(prt, 'post', 'projects', body({ quotationId: open.id }))).status).toBe(403);
    expect(
      (await http(pima, 'post', 'projects', body({ quotationId: open.id, endDate: '2026-12-09' })))
        .body.code,
    ).toBe('DATES_INVALID');
  });
});

describe('WBS dan BOQ', () => {
  it('kodenya bertingkat dan tidak dipakai ulang selama masih ada', async () => {
    const steel = await wbs('Rangka');
    await wbs('Potong', steel);
    const weld = await wbs('Las', steel);
    await wbs('Pasang');
    expect(await codes()).toEqual(['1 Rangka', '1.1 Potong', '1.2 Las', '2 Pasang']);
    expect((await send(`wbs/${steel}/remove`)).body.code).toBe('WRONG_STATUS');
    await ok(send(`wbs/${weld}/remove`));
    await ok(http(pima, 'put', `projects/${project}/wbs/${steel}`, { name: 'Rangka baja' }));
    expect(await codes()).toEqual(['1 Rangka baja', '1.1 Potong', '2 Pasang']);
    let parent = weld;
    parent = await wbs('Tiga', await wbs('Dua', steel));
    parent = await wbs('Empat', parent);
    expect(
      (await http(pima, 'post', `projects/${project}/wbs`, { parentId: parent, name: 'Lima' })).body
        .code,
    ).toBe('WBS_TOO_DEEP');
  });

  it('BOQ menghitung berat dari dimensi dan massa jenis', async () => {
    const steel = await wbs('Rangka');
    const cut = await wbs('Potong', steel);
    const plate = {
      wbsId: cut,
      itemId: item.OLI,
      description: 'Plat 10 mm',
      qty: '4',
      uomId: other.kg,
      lengthMm: '2400',
      widthMm: '1200',
      thicknessMm: '10',
      density: '7850',
    };
    const boq = async (lines: object[]) =>
      http(pima, 'put', `projects/${project}/boq`, { version: (await detail()).version, lines });
    expect((await boq([{ ...plate, wbsId: steel }])).body.code).toBe('WBS_NOT_LEAF');
    expect((await boq([{ ...plate, density: null }])).body.code).toBe('SIZE_INCOMPLETE');
    const work = {
      ...plate,
      itemId: null,
      description: 'Pengecatan',
      lengthMm: null,
      widthMm: null,
      thicknessMm: null,
      density: null,
    };
    await ok(boq([plate, work]));
    // 2,4 m x 1,2 m x 0,01 m x 7.850 kg/m3 x 4.
    expect((await detail()).boq).toMatchObject([
      { wbsCode: '1.1', weightKg: '904.32' },
      { description: 'Pengecatan', weightKg: null, item: null },
    ]);
    // Pekerjaan yang sudah punya BOQ tidak bisa dirinci atau dihapus.
    expect(
      (await http(pima, 'post', `projects/${project}/wbs`, { parentId: cut, name: 'X' })).body.code,
    ).toBe('WRONG_STATUS');
    expect((await send(`wbs/${cut}/remove`)).body.code).toBe('WRONG_STATUS');
  });
});

describe('anggaran', () => {
  let cut: string;
  let paint: string;

  beforeEach(async () => {
    const steel = await wbs('Rangka');
    cut = await wbs('Potong', steel);
    paint = await wbs('Cat', steel);
  });

  it('disetujui Manajer Engineering lalu Direktur, dan mengaktifkan proyek', async () => {
    const id = await newBudget();
    expect((await act(id, 'submit')).body.code).toBe('BUDGET_EMPTY');
    await ok(save(id, [line(cut, 'MATERIAL', '5000000'), line(cut, 'LABOUR', '1000000.5')]));
    await ok(act(id, 'submit'));
    expect((await save(id, [line(cut, 'MATERIAL', '1')])).body.code).toBe('WRONG_STATUS');
    expect((await send('cancel', { reason: 'Batal' })).body.code).toBe('WRONG_STATUS');
    // Direktur belum bisa memutuskan sebelum level pertama.
    expect((await budgetOf(id, as.dira)).decidableStepId).toBeNull();
    await ok(f.approve(id, enma));
    expect((await detail()).status).toBe('PLANNING');
    await ok(f.approve(id, as.dira));
    const now = await detail();
    expect(now).toMatchObject({ status: 'ACTIVE', budget: '6000000.50' });
    expect(now.wbs.map((row: { code: string; budget: string }) => [row.code, row.budget])).toEqual([
      ['1', '6000000.50'],
      ['1.1', '6000000.50'],
      ['1.2', '0.00'],
    ]);
    expect((await send('cancel', { reason: 'Batal' })).body.code).toBe('WRONG_STATUS');
  });

  it('versi berlaku hanya diganti lewat revisi yang disetujui', async () => {
    const first = await approved([
      line(cut, 'MATERIAL', '5000000'),
      line(paint, 'SUBCON', '2000000'),
    ]);
    expect((await budgetOf(first)).commands).toEqual([]);
    const second = await newBudget('Harga baja naik');
    expect(
      (await http(pima, 'post', `projects/${project}/budgets`, { reason: 'x' })).body.code,
    ).toBe('WRONG_STATUS');
    expect(await budgetOf(second)).toMatchObject({ total: '7000000.00' });
    await ok(save(second, [line(cut, 'MATERIAL', '6000000')], 'Harga baja naik'));
    expect(await budgetOf(second)).toMatchObject({
      versionNo: 2,
      total: '6000000.00',
      currentTotal: '7000000.00',
      lines: [
        { wbsCode: '1.1', amount: '6000000.00', current: '5000000.00' },
        { wbsCode: '1.2', amount: '0.00', current: '2000000.00' },
      ],
    });
    expect((await detail()).budget).toBe('7000000.00');
    await ok(act(second, 'submit'));
    await ok(f.approve(second, enma));
    await ok(f.approve(second, as.dira));
    expect((await budgetOf(first)).status).toBe('SUPERSEDED');
    expect((await detail()).budget).toBe('6000000.00');
    // Isi versi yang berlaku tidak bisa diubah dari jalur mana pun.
    await expect(
      f.query('delete from engineering.budget_line where budget_id = $1', [second]),
    ).rejects.toThrow('sudah diajukan');
  });

  it('hanya di pekerjaan terbawah, satu baris per jenis biaya', async () => {
    const id = await newBudget();
    const [steel] = (await detail()).wbs;
    expect((await save(id, [line(steel.id, 'MATERIAL', '1')])).body.code).toBe('WBS_NOT_LEAF');
    expect(
      (await save(id, [line(cut, 'MATERIAL', '1'), line(cut, 'MATERIAL', '2')])).body.code,
    ).toBe('LINE_DUPLICATE');
    expect((await save(id, [line(cut, 'MATERIAL', '0')])).status).toBe(400);
    await ok(save(id, [line(cut, 'MATERIAL', '10')]));
    expect(
      (await http(pima, 'post', `projects/${project}/wbs`, { parentId: cut, name: 'X' })).body.code,
    ).toBe('WRONG_STATUS');
  });

  it('isi kontrak tetap setelah anggaran disetujui; jadwalnya masih bisa diubah', async () => {
    const put = async (more: object) => {
      const { quotationId: _, ...content } = body(more);
      return http(pima, 'put', `projects/${project}`, {
        ...content,
        version: (await detail()).version,
      });
    };
    await ok(put({ retentionPct: '10' }));
    await approved([line(cut, 'MATERIAL', '10')]);
    for (const more of [
      { retentionPct: '5' },
      { retentionPct: '10', maintenanceMonths: 12 },
      { retentionPct: '10', contractNo: 'X' },
      { retentionPct: '10', contractDate: '2026-12-02' },
    ]) {
      expect((await put(more)).body.code).toBe('CONTRACT_FIXED');
    }
    await ok(put({ retentionPct: '10', endDate: '2027-12-31' }));
    expect((await detail()).endDate).toBe('2027-12-31');
  });

  it('nilainya tidak terlihat oleh Gudang, dan draft bisa ditarik', async () => {
    const id = await newBudget();
    await ok(save(id, [line(cut, 'MATERIAL', '10')]));
    const prt = await f.user('pmprt', ['PROJECT_MANAGER'], ['PRT']);
    const { version } = await budgetOf(id);
    await http(prt, 'post', `project-budgets/${id}/submit`, { version }).expect(403);
    await ok(act(id, 'submit'));
    await ok(act(id, 'withdraw'));
    expect((await budgetOf(id)).status).toBe('DRAFT');
    const gudang = await f.user('gudeng', ['WAREHOUSE'], ['ENG']);
    await http(gudang, 'get', `project-budgets/${id}`).expect(403);
    const { budgets, wbs: rows } = await detail(gudang);
    expect(budgets[0].total).toBeNull();
    expect(rows[0].budget).toBeNull();
  });
});
