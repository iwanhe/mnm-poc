import { setTimeout as sleep } from 'node:timers/promises';
import { beforeEach, describe, expect, it } from 'vitest';
import { engineering } from './support/projects.ts';
import { selling } from './support/sales.ts';
import { stockFixture } from './support/stock-fixture.ts';

const f = stockFixture();
const s = selling(f);
const e = engineering(f, s);
const { http, other, users } = f;
const { as, get, make, ok, command } = s;
const { team, wbs, state } = e;

const project = (user = team.pima) => get(`projects/${state.project}`, user);
const progress = () => get(`projects/${state.project}/progress`, team.pima);
const amounts = async (lines: Record<string, string>) =>
  http(team.pima, 'put', `projects/${state.project}/contract-amounts`, {
    version: (await project()).version,
    lines: Object.entries(lines).map(([name, amount]) => ({ wbsId: wbs[name], amount })),
  });
const claimBody = (name: string, pct: string) => ({
  claimDate: '2026-12-20',
  description: 'Termin',
  correctionReason: null,
  lines: [{ wbsId: wbs[name], pct }],
});
const addWork = async (name: string) => {
  const path = `projects/${state.project}/wbs`;
  await ok(http(team.pima, 'post', path, { parentId: null, name }));
  wbs[name] = (await project()).wbs.find((row: { name: string }) => row.name === name).id;
};

/** Kontrak 10.000.000, berjalan. */
beforeEach(() => e.budget([['Potong', 'MATERIAL', '1000000']]));

describe('quotation tambahan untuk proyek', () => {
  it('menambah nilai kontrak saat customer menerimanya, setelah disetujui Direktur', async () => {
    const id = await make('quotations', await e.additionBody());
    const quotation = await get(`quotations/${id}`);
    expect(quotation).toMatchObject({
      amount: '2000000',
      project: null,
      additionalProject: { id: state.project, docNo: (await project()).projectNo },
    });
    await ok(command(`quotations/${id}`, 'submit'));
    const [waiting] = (await http(as.dira, 'get', 'approvals/inbox')).body;
    expect(waiting.title).toContain(`Quotation tambahan ${quotation.additionalProject.docNo}`);
    await ok(f.approve(id, as.dira));
    expect(await project()).toMatchObject({ contractValue: '10000000.00', additions: [] });

    await ok(e.accept(id));
    expect(await project()).toMatchObject({
      contractValue: '12000000.00',
      additions: [{ id, docNo: quotation.quotationNo, amount: '2000000.00' }],
    });
    expect((await e.accept(id)).status).toBe(409);
    expect((await project()).contractValue).toBe('12000000.00');
    const audit = await f.number(
      `select count(*)::text as n from audit.event where action like '%contract_increased'`,
    );
    expect(audit).toBe('1');

    await e.addition('50000.5');
    expect((await project()).contractValue).toBe('12500005.00');
    expect((await project()).additions).toHaveLength(2);
    // Nilai dan rinciannya hanya untuk yang boleh melihat biaya proyek.
    const store = await get(`projects/${state.project}`, users.gudangEng);
    expect(store).toMatchObject({ contractValue: null, additions: [{ amount: null }, {}] });
  });

  it('tidak bisa dipakai lagi untuk Sales Order atau proyek baru', async () => {
    const id = await e.addition();
    expect((await get(`quotations/${id}`)).commands).toEqual([]);
    const { lines } = await get(`quotations/${id}`);
    const order = s.orderBody('QUOTATION', id, [s.orderLine(lines[0].id, '1')]);
    expect((await http(as.sela, 'post', 'sales-orders', order)).body.code).toBe('WRONG_STATUS');
    expect(await get('projects/sources', team.pima)).toEqual([]);
    const second = await http(team.pima, 'post', 'projects', {
      quotationId: id,
      name: 'Pagar',
      contractNo: 'K-8',
      contractDate: '2026-12-01',
      retentionPct: '0',
      maintenanceMonths: 0,
      startDate: '2026-12-10',
      endDate: '2027-06-30',
      notes: null,
    });
    expect(second.body.message).toMatch(/sudah dipakai PRJ-/);
  });

  it('hanya untuk proyek berjalan milik customer yang sama, dengan termin yang sama', async () => {
    const post = (body: object) => http(as.sela, 'post', 'quotations', body);
    const body = await e.additionBody();
    const inquiry = await get(`inquiries/${body.inquiryId}`);
    expect(inquiry.projects).toMatchObject([{ id: state.project, name: 'Rangka gudang' }]);

    const cash = await f.insert('mdm.payment_term', { code: 'CASH', name: 'Tunai', days: 0 });
    expect((await post({ ...body, paymentTermId: cash })).body.code).toBe('TERM_MISMATCH');

    const customer = await f.number(
      `insert into mdm.customer select (jsonb_populate_record(c, jsonb_build_object(
         'id', uuidv7(), 'code', 'C-LAIN', 'name', 'Customer lain', 'tax_id', null))).*
         from mdm.customer c where id = $1 returning id::text as n`,
      [other.customer],
    );
    const move = (id: string) => f.query('update engineering.project set customer_id = $1', [id]);
    await move(customer);
    expect((await post(body)).body.code).toBe('PROJECT_MISMATCH');
    expect((await get(`inquiries/${body.inquiryId}`)).projects).toEqual([]);
    await move(other.customer!);

    const draft = (await post(body)).body.id;
    const sent = await e.offered();
    await f.query(`update engineering.project set status = 'CLOSED'`);
    expect((await post(body)).body.code).toBe('WRONG_STATUS');
    expect((await command(`quotations/${draft}`, 'submit')).body.code).toBe('WRONG_STATUS');
    expect((await e.accept(sent)).body.code).toBe('WRONG_STATUS');
    expect((await get(`quotations/${sent}`)).status).toBe('SENT');
    await ok(command(`quotations/${sent}`, 'decline', { response: 'Batal' }));
    expect((await project()).contractValue).toBe('10000000.00');
  });

  it('dua tambahan yang diterima bersamaan sama-sama terhitung', async () => {
    const [first, second] = [await e.offered(), await e.offered('100000')];
    const results = await Promise.all([e.accept(first), e.accept(second)]);
    expect(results.map(({ status }) => status)).toEqual([204, 204]);
    expect((await project()).contractValue).toBe('13000000.00');
  });

  it('menunggu perubahan proyek yang sedang berjalan, supaya nilainya tidak tertimpa', async () => {
    const id = await e.offered();
    await f.query('begin');
    await f.query(`update engineering.project set contract_value = contract_value + 1`);
    const accepting = Promise.resolve(e.accept(id));
    await sleep(500);
    await f.query('commit');
    await ok(accepting);
    expect((await project()).contractValue).toBe('12000001.00');
    // Mengembalikan nilainya, karena yang tadi bukan dari quotation.
    await f.query(`update engineering.project set contract_value = contract_value - 1`);
  });

  it('perkiraan laba bulan sebelumnya tidak ikut berubah', async () => {
    const { version } = await project();
    await ok(
      http(team.pima, 'put', `projects/${state.project}/estimate`, {
        version,
        lines: ['Potong', 'Pasang'].map((name) => ({ wbsId: wbs[name], remaining: '1000000' })),
      }),
    );
    await e.addition();
    const forecast = () => get(`projects/${state.project}/forecast`, team.pima);
    expect(await forecast()).toMatchObject({ margin: '10000000.00' });
    expect((await forecast()).history[0].margin).toBe('10000000.00');
    await f.query(`update engineering.project_estimate set period = period - interval '1 month'`);
    expect((await forecast()).history[0].margin).toBe('8000000.00');
  });

  it('dibagi ke pekerjaan yang belum diklaim, tanpa mengubah yang sudah', async () => {
    await ok(amounts({ Potong: '7000000', Pasang: '3000000' }));
    const path = `projects/${state.project}/progress-claims`;
    await make(path, claimBody('Potong', '50'), team.pima);
    expect((await amounts({ Potong: '6000000', Pasang: '4000000' })).body.code).toBe(
      'WRONG_STATUS',
    );
    expect((await progress()).canSetAmounts).toBe(false);

    await e.addition();
    await addWork('Pagar');
    expect(await progress()).toMatchObject({
      canSetAmounts: true,
      canClaim: false,
      lines: [{ claimed: true }, { claimed: false }, { claimed: false }],
    });
    const { body: early } = await http(team.pima, 'post', path, claimBody('Pasang', '10'));
    expect(early.code).toMatch(/CONTRACT_AMOUNTS_MISMATCH|WRONG_STATUS/);
    const { body: refused } = await amounts({ Potong: '9000000', Pasang: '3000000' });
    expect(refused.message).toMatch(/Potong sudah pernah diklaim/);
    expect((await amounts({ Pasang: '12000000' })).body.message).toMatch(/Potong/);
    await ok(amounts({ Potong: '7000000', Pasang: '3500000', Pagar: '1500000' }));
    expect(await progress()).toMatchObject({
      contractValue: '12000000.00',
      canSetAmounts: false,
      lines: [
        { contractAmount: '7000000.00' },
        { contractAmount: '3500000.00' },
        { contractAmount: '1500000.00' },
      ],
    });
    // Setelah habis dibagi, terkunci lagi.
    const moved = await amounts({ Potong: '7000000', Pasang: '3000000', Pagar: '2000000' });
    expect(moved.body.code).toBe('WRONG_STATUS');
  });
});
