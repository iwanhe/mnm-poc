import { beforeEach, describe, expect, it } from 'vitest';
import { engineering } from './support/projects.ts';
import { selling } from './support/sales.ts';
import { DAY, stockFixture } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const s = selling(f);
const e = engineering(f, s);
const { http, item, loc, bu, users } = f;
const { as, get, make, ok } = s;
const { team, wbs, state, budget, requisition } = e;

let finance: SignedInUser;
let las: string;
let order: string;

const project = () => get(`projects/${state.project}`, team.pima);
const forecast = (user = team.pima) => get(`projects/${state.project}/forecast`, user);
const estimate = async (lines: [string, string][], user = team.pima) =>
  http(user, 'put', `projects/${state.project}/estimate`, {
    version: (await project()).version,
    lines: lines.map(([name, remaining]) => ({ wbsId: wbs[name], remaining })),
  });
const both = (potong: string, pasang: string) =>
  estimate([
    ['Potong', potong],
    ['Pasang', pasang],
  ]);
const close = async (user = finance) =>
  http(user, 'post', `projects/${state.project}/close`, { version: (await project()).version });
const act = async (name: string, more: object = {}, user = team.pima) =>
  http(user, 'post', `work-orders/${order}/${name}`, {
    version: (await get(`work-orders/${order}`, team.pima)).version,
    ...more,
  });
const summary = async () => {
  const { actual, committed, remaining, eac, margin, provision } = await forecast();
  return [actual, committed, remaining, eac, margin, provision].map(Number);
};

/** Kontrak 10.000.000. Work Order-nya 10 jam mesin dengan tarif 100.000. */
beforeEach(async () => {
  finance = await f.user('finen', ['FINANCE'], ['ENG']);
  las = await f.insert('production.work_center', {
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
  await f.receive('TINTA', '20', '100000', { locationId: loc['ENG-RM'] });
  await budget([
    ['Potong', 'MATERIAL', '2000000'],
    ['Potong', 'MACHINE', '1000000'],
    ['Pasang', 'SUBCON', '3000000'],
  ]);
  order = await make(
    'work-orders',
    {
      wbsId: wbs.Potong,
      type: 'FABRICATION',
      description: 'Rangka',
      startDate: '2026-12-10',
      endDate: '2027-01-31',
      operations: [{ name: 'Las', workCenterId: las, machineHours: '10', labourHours: '0' }],
      materials: [{ itemId: item.TINTA, qty: '5' }],
    },
    team.pima,
  );
});

const work = async () => {
  const { operations } = await get(`work-orders/${order}`, team.pima);
  await ok(act('release'));
  const body = { operationId: operations[0].id, reportDate: DAY, notes: null };
  const report = { ...body, machineHours: '4', labourHours: '0' };
  await make(`work-orders/${order}/reports`, report, team.pima);
  const balanceId = await f.number(
    `select id::text as n from inventory.stock_balance where item_id = $1 and location_id = $2`,
    [item.TINTA, loc['ENG-RM']],
  );
  await ok(act('issue', { lines: [{ balanceId, qty: '5' }] }, users.gudangEng));
};

describe('perkiraan biaya akhir proyek', () => {
  it('memakai anggaran sampai Manajer Proyek mengisi perkiraan sisa', async () => {
    expect(await summary()).toEqual([0, 0, 6000000, 6000000, 4000000, 0]);
    expect(await forecast()).toMatchObject({ outdated: true, canEstimate: true, canClose: false });
    await work();
    // Aktual 400.000 + 500.000, dan 6 jam lagi yang direncanakan.
    expect(await summary()).toEqual([900000, 600000, 4500000, 6000000, 4000000, 0]);

    await ok(both('1000000', '2500000'));
    expect(await summary()).toEqual([900000, 600000, 3500000, 5000000, 5000000, 0]);
    const now = await forecast();
    expect(now).toMatchObject({
      outdated: false,
      history: [{ eac: '5000000.00', margin: '5000000.00' }],
    });
    expect(now.history[0].period).toMatch(/^\d{4}-\d{2}-01$/);
    // Bulan yang sama diganti, bukan ditambah.
    await ok(both('0', '2500000'));
    expect((await forecast()).history).toHaveLength(1);
    expect(await summary()).toEqual([900000, 600000, 2500000, 4000000, 6000000, 0]);
  });

  it('pesanan baru mengambil dari perkiraan sisa, dan EAC hanya naik bila melebihinya', async () => {
    await ok(both('1000000', '0'));
    expect((await summary())[3]).toBe(1000000);
    const pr = await requisition('Potong', [['TINTA', '8', '100000']]);
    const submit = async () =>
      http(team.pima, 'post', `purchase-requisitions/${pr}/submit`, {
        version: (await get(`purchase-requisitions/${pr}`, team.pima)).version,
      });
    await ok(submit());
    expect(await summary()).toEqual([0, 800000, 200000, 1000000, 9000000, 0]);
    await work();
    expect(await summary()).toEqual([900000, 1400000, 0, 2300000, 7700000, 0]);
  });

  it('proyek yang diperkirakan rugi ditandai, dengan usulan cadangan', async () => {
    await work();
    await ok(both('8500000', '2000000'));
    // EAC 12.000.000, rugi 2.000.000, dan 7,5% biayanya sudah terjadi.
    expect(await summary()).toEqual([900000, 600000, 10500000, 12000000, -2000000, 1850000]);
    const losing = async (user: SignedInUser) =>
      (await get('projects', user)).items.map((row: { losing: boolean | null }) => row.losing);
    expect(await losing(as.dira)).toEqual([true]);
    expect((await project()).losing).toBe(true);
    expect(await losing(users.gudangEng)).toEqual([null]);
    await ok(both('6500000', '2000000'));
    expect(await losing(as.dira)).toEqual([false]);
  });

  it('pekerjaan yang dirinci tidak ikut dihitung', async () => {
    const add = (parentId: string | null, name: string) =>
      http(team.pima, 'post', `projects/${state.project}/wbs`, { parentId, name });
    await ok(add(null, 'Cat'));
    const { id } = (await project()).wbs.find((row: { name: string }) => row.name === 'Cat');
    await ok(add(id, 'Dasar'));
    const codes = (await forecast()).lines.map((line: { code: string }) => line.code);
    expect(codes).toEqual(['1', '2', '3.1']);
  });

  it('semua pekerjaan diisi, oleh Manajer Proyek di BU-nya', async () => {
    expect((await estimate([['Potong', '1']])).body.code).toBe('LINE_MISSING');
    const twice = await estimate([
      ['Potong', '1'],
      ['Potong', '2'],
    ]);
    expect(twice.body.code).toBe('LINE_DUPLICATE');
    expect((await estimate([['Potong', '-1']])).status).toBe(400);
    const other = await f.user('pmprt', ['PROJECT_MANAGER'], ['PRT']);
    const all: [string, string][] = [
      ['Potong', '1'],
      ['Pasang', '1'],
    ];
    expect((await estimate(all, other)).status).toBe(403);
    await http(other, 'get', `projects/${state.project}/forecast`).expect(404);
  });
});

describe('penutupan proyek', () => {
  const claimAll = async (pct = '100') => {
    const id = await make(
      `projects/${state.project}/progress-claims`,
      {
        claimDate: '2026-12-20',
        description: 'Termin',
        correctionReason: null,
        lines: [
          { wbsId: wbs.Potong, pct },
          { wbsId: wbs.Pasang, pct: '100' },
        ],
      },
      team.pima,
    );
    const step = async (name: string, more: object = {}) => {
      const { version } = await get(`progress-claims/${id}`, team.pima);
      return http(team.pima, 'post', `progress-claims/${id}/${name}`, { version, ...more });
    };
    const attach = (text: string) =>
      http(team.pima, 'post', `progress-claims/${id}/evidence`).attach(
        'file',
        Buffer.from(`%PDF-${id}${text}`),
        'a.pdf',
      );
    await ok(attach('bukti'));
    await ok(step('submit'));
    await ok(f.approve(id, team.enma));
    await ok(attach('bast'));
    await ok(step('accept', { bastNo: 'B-1', bastDate: '2026-12-21' }));
    expect(await blockers()).toContain('Belum ditagih ke customer: PC-');
    await make(
      'customer-invoices',
      {
        kind: 'PROGRESS',
        sourceIds: [id],
        invoiceDate: '2026-12-21',
        paymentTermId: f.other.term,
        taxInvoiceNo: null,
        vatRateId: null,
        vatAmount: null,
        notes: null,
      },
      finance,
    );
  };
  const blockers = async () => (await forecast(finance)).blockers.join(' ');

  beforeEach(async () => {
    expect(await blockers()).toContain('belum habis dibagi');
    await ok(
      http(team.pima, 'put', `projects/${state.project}/contract-amounts`, {
        version: (await project()).version,
        lines: [
          { wbsId: wbs.Potong, amount: '7000000' },
          { wbsId: wbs.Pasang, amount: '3000000' },
        ],
      }),
    );
  });

  it('menunggu pekerjaan, pesanan, dan progresnya selesai, lalu biayanya terkunci', async () => {
    await work();
    expect(await blockers()).toMatch(/Work Order belum selesai: WO-.*pesanan terbuka Rp600.000/);
    expect((await close()).body.code).toBe('PROJECT_NOT_READY');
    await ok(act('complete'));
    await claimAll('99');
    expect(await blockers()).toBe('Belum disetujui customer 100%: 1 Potong.');
    await claimAll();
    expect(await forecast(finance)).toMatchObject({ blockers: [], canClose: true });
    const other = await f.user('finprt', ['FINANCE'], ['PRT']);
    expect((await close(other)).status).toBe(403);
    await ok(close());
    expect((await project()).status).toBe('CLOSED');
    expect(await forecast(finance)).toMatchObject({ outdated: false, blockers: [] });
    expect(await summary()).toEqual([900000, 0, 0, 900000, 9100000, 0]);
    expect((await close()).body.code).toBe('WRONG_STATUS');
    expect((await both('1', '1')).body.code).toBe('WRONG_STATUS');
    expect((await act('resume')).status).toBe(409);
  });

  it('juga menunggu klaim dan revisi anggaran yang sedang diproses', async () => {
    await ok(act('cancel', { reason: 'Batal' }));
    await claimAll();
    const lower = await make(
      `projects/${state.project}/progress-claims`,
      {
        claimDate: '2026-12-22',
        description: 'Koreksi',
        correctionReason: 'Ukur ulang',
        lines: [{ wbsId: wbs.Potong, pct: '90' }],
      },
      team.pima,
    );
    expect(await blockers()).toMatch(/^Klaim progres belum selesai: PC-\S+\.$/);
    await ok(
      http(team.pima, 'post', `progress-claims/${lower}/cancel`, { version: 1, reason: 'Batal' }),
    );
    expect(await blockers()).toBe('');
    await e.submitBudget([['Potong', 'MATERIAL', '9000000']]);
    expect(await blockers()).toMatch(/^Masih ada revisi anggaran/);
    expect((await close()).body.code).toBe('PROJECT_NOT_READY');
  });

  it('juga menunggu jawaban atas quotation tambahan dan tagihannya', async () => {
    await ok(act('cancel', { reason: 'Batal' }));
    await claimAll();
    await make('quotations', await e.additionBody());
    expect(await blockers()).toBe('');
    const id = await e.offered();
    expect(await blockers()).toMatch(/^Quotation tambahan belum dijawab customer: \S+\.$/);
    await ok(e.accept(id));
    expect(await blockers()).toBe('Nilai kontraknya belum habis dibagi ke pekerjaan.');
    expect((await close()).body.code).toBe('PROJECT_NOT_READY');
  });

  it('menemukan biaya yang tidak cocok dengan buku besar', async () => {
    f.allowMismatch();
    await work();
    await ok(act('complete'));
    await claimAll();
    await f.query('begin');
    await f.query(`set local session_replication_role = replica`);
    await f.query(`update engineering.work_order_report set machine_cost = machine_cost - 1000`);
    await f.query('commit');
    expect(await blockers()).toBe('Biaya proyek berbeda Rp1.000 dari buku besar.');
    expect((await close()).body.code).toBe('PROJECT_NOT_READY');
  });
});
