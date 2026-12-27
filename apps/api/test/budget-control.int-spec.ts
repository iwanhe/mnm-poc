import { beforeEach, describe, expect, it } from 'vitest';
import { BudgetControl } from '../src/modules/engineering/budget-control.service.ts';
import { StockPostingService } from '../src/modules/inventory/stock-posting.service.ts';
import { engineering } from './support/projects.ts';
import { selling } from './support/sales.ts';
import { DAY, stockFixture } from './support/stock-fixture.ts';

const f = stockFixture();
const s = selling(f);
const e = engineering(f, s);
const { http, item, loc, other, users, balanceOf } = f;
const { as, get, make, command, ok } = s;
const { team, wbs, state, submitBudget, budget, requisitionBody, requisition, control } = e;

const submit = (id: string) => command(`purchase-requisitions/${id}`, 'submit', {}, team.pima);
const approved = async (name: string, lines: [string, string, string][]) => {
  const id = await requisition(name, lines);
  await ok(submit(id));
  await ok(f.approve(id, team.spv));
  return get(`purchase-requisitions/${id}`, team.proc);
};
const orderBody = (lines: { id: string; qty: string }[], unitPrice: string) => ({
  vendorId: other.vendor,
  paymentTermId: other.term,
  expectedDate: '2099-01-01',
  vendorReason: 'Langganan',
  notes: null,
  lines: lines.map(({ id, qty }) => ({ requisitionLineId: id, qty, unitPrice })),
});
/** PO yang disetujui untuk semua baris PR ini. */
const ordered = async (name: string, lines: [string, string, string][], price: string) => {
  const pr = await approved(name, lines);
  const id = await make('purchase-orders', orderBody(pr.lines, price), team.proc);
  await ok(command(`purchase-orders/${id}`, 'submit', {}, team.proc));
  await ok(f.approve(id, users.fina));
  return id;
};
const orderOf = (id: string) => get(`purchase-orders/${id}`, team.proc);
const receiveService = async (id: string, qty: string, user = team.pima) => {
  const { version, lines } = await orderOf(id);
  return http(user, 'post', 'service-receipts', {
    orderId: id,
    version,
    orderLineId: lines[0].id,
    receiptDate: DAY,
    reference: 'BA-1',
    qty,
  });
};
const receiveGoods = async (id: string, qty: string) => {
  const { version, lines } = await orderOf(id);
  const response = await http(users.gudangEng, 'post', 'goods-receipts', {
    orderId: id,
    version,
    receiptDate: DAY,
    deliveryNote: 'SJ-1',
    lines: [{ orderLineId: lines[0].id, qty, locationId: loc['ENG-RM'], binId: null, lotNo: null }],
  });
  expect(response.body).toMatchObject({ id: expect.any(String) });
};
const use = (qty: string, name = 'Potong') =>
  f.post(
    [
      {
        txnType: 'ISSUE',
        itemId: item.TINTA!,
        qty,
        locationId: loc['ENG-RM']!,
        wbsId: wbs[name]!,
      },
    ],
    users.gudangEng,
  );

describe('anggaran saat meminta dan memesan', () => {
  beforeEach(() =>
    budget([
      ['Potong', 'MATERIAL', '1000000'],
      ['Potong', 'SUBCON', '500000'],
    ]),
  );

  it('PR dihitung sejak diajukan, menurut jenis biayanya', async () => {
    const id = await requisition('Potong', [
      ['TINTA', '6', '100000'],
      ['JASA', '1', '500000'],
    ]);
    expect(await control('Potong', 'MATERIAL')).toEqual([1000000, 0, 0, 0, 1000000]);
    await ok(submit(id));
    expect(await control('Potong', 'MATERIAL')).toEqual([1000000, 600000, 0, 0, 400000]);
    expect(await control('Potong', 'SUBCON')).toEqual([500000, 500000, 0, 0, 0]);
    expect((await get(`purchase-requisitions/${id}`, team.pima)).wbs).toMatchObject({
      projectId: state.project,
      code: '1',
      name: 'Potong',
    });

    const more = await requisition('Potong', [['TINTA', '4.00001', '100000']]);
    const response = await submit(more);
    expect(response.body).toMatchObject({
      code: 'BUDGET_EXCEEDED',
      message: expect.stringContaining('Rp1.'),
    });
    expect((await get(`purchase-requisitions/${more}`, team.pima)).status).toBe('DRAFT');
    // Ditarik berarti anggarannya longgar lagi.
    await ok(http(team.pima, 'post', `purchase-requisitions/${id}/withdraw`));
    await ok(submit(more));
  });

  it('pekerjaan dan jenis biaya tanpa anggaran ditolak', async () => {
    const id = await requisition('Pasang', [['TINTA', '1', '1']]);
    expect((await submit(id)).body.code).toBe('BUDGET_EXCEEDED');
  });

  it('dua PR bersamaan tidak sama-sama lolos', async () => {
    const ids = [];
    for (let n = 0; n < 4; n++) ids.push(await requisition('Potong', [['TINTA', '6', '100000']]));
    const results = await Promise.all(ids.map(submit));
    expect(results.map(({ status }) => status).sort()).toEqual([204, 409, 409, 409]);
  });

  it('pemeriksaan bersamaan bergantian, walau dokumennya berbeda', async () => {
    const ids = [
      await requisition('Potong', [['TINTA', '6', '100000']]),
      await requisition('Potong', [['TINTA', '6', '100000']]),
    ];
    const results = await Promise.allSettled(
      ids.map((id) =>
        f.db().run(team.pima, async (tx) => {
          await f
            .service(BudgetControl)
            .guard(tx, [wbs.Potong], () =>
              tx.purchaseRequisition.update({ where: { id }, data: { status: 'SUBMITTED' } }),
            );
          // Belum commit saat transaksi lain memeriksa.
          await tx.$executeRaw`select pg_sleep(0.5)`;
        }),
      ),
    );
    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('harga PO yang lebih tinggi dari PR ikut diperiksa', async () => {
    const pr = await approved('Potong', [['TINTA', '10', '100000']]);
    const post = (price: string) =>
      http(team.proc, 'post', 'purchase-orders', orderBody(pr.lines, price));
    expect((await post('100001')).body.code).toBe('BUDGET_EXCEEDED');
    const { body } = await post('90000');
    expect(await control('Potong', 'MATERIAL')).toEqual([1000000, 900000, 0, 0, 100000]);
    const change = async (price: string) =>
      http(team.proc, 'put', `purchase-orders/${body.id}`, {
        ...orderBody(pr.lines, price),
        version: (await orderOf(body.id)).version,
      });
    expect((await change('100001')).body.code).toBe('BUDGET_EXCEEDED');
    await ok(change('100000'));
  });

  it('PR proyek hanya di BU proyek, untuk pekerjaan yang berjalan, dan satu tujuan', async () => {
    const send = async (more: object) =>
      (
        await http(team.pima, 'post', 'purchase-requisitions', {
          ...requisitionBody('Potong', [['TINTA', '1', '1']]),
          ...more,
        })
      ).body.code;
    expect(await send({ jobId: wbs.Pasang })).toBe('TARGET_AMBIGUOUS');
    const both = await f.user('pmall', ['PROJECT_MANAGER'], ['ENG', 'PRT']);
    await f.join(both, 'PRT');
    const wrong = await http(both, 'post', 'purchase-requisitions', {
      ...requisitionBody('Potong', [['TINTA', '1', '1']]),
      departmentId: f.dept.PRT,
      warehouseId: other['WH-PRT'],
    });
    expect(wrong.body.code).toBe('WBS_INVALID');
    await f.query(`update engineering.project set status = 'PLANNING'`);
    expect(await send({})).toBe('WBS_INVALID');
  });

  it('anggaran tidak bisa diturunkan di bawah yang sudah dipesan', async () => {
    await approved('Potong', [['TINTA', '6', '100000']]);
    const low = await submitBudget([
      ['Potong', 'MATERIAL', '599999'],
      ['Potong', 'SUBCON', '500000'],
    ]);
    expect((await f.approve(low, as.dira)).body.code).toBe('BUDGET_BELOW_USED');
    await ok(http(team.pima, 'post', `project-budgets/${low}/withdraw`));
    const version = (await get(`project-budgets/${low}`, team.pima)).version;
    await ok(
      http(team.pima, 'put', `project-budgets/${low}`, {
        version,
        reason: 'Turun',
        lines: [{ wbsId: wbs.Potong, costType: 'MATERIAL', amount: '600000' }],
      }),
    );
    await ok(http(team.pima, 'post', `project-budgets/${low}/submit`, { version: version + 1 }));
    await ok(f.approve(low, team.enma));
    await ok(f.approve(low, as.dira));
    expect(await control('Potong', 'MATERIAL')).toEqual([600000, 600000, 0, 0, 0]);
  });
});

describe('biaya aktual', () => {
  beforeEach(() =>
    budget([
      ['Potong', 'MATERIAL', '1000000'],
      ['Potong', 'SUBCON', '500000'],
      ['Pasang', 'MATERIAL', '300000'],
    ]),
  );

  it('jasa langsung menjadi biaya proyek saat diterima, dan bisa dibatalkan', async () => {
    const id = await ordered('Potong', [['JASA', '2', '250000']], '250000');
    await receiveService(id, '1').then(({ status }) => expect(status).toBe(201));
    expect(await control('Potong', 'SUBCON')).toEqual([500000, 250000, 0, 250000, 0]);
    expect(await balanceOf('PROYEK')).toBe('250000');
    expect(await balanceOf('GRIR')).toBe('-250000');
    const order = await orderOf(id);
    expect(order.serviceReceipts[0]).toMatchObject({ job: null, wbs: { code: '1' } });
    await ok(
      http(team.pima, 'post', `service-receipts/${order.serviceReceipts[0].id}/cancel`, {
        version: order.version,
        reason: 'Salah',
      }),
    );
    expect(await control('Potong', 'SUBCON')).toEqual([500000, 500000, 0, 0, 0]);
    expect(await balanceOf('PROYEK')).toBe('0');
  });

  it('jasa proyek dinyatakan selesai oleh Manajer Proyek, bukan Manajer Produksi', async () => {
    const id = await ordered('Potong', [['JASA', '1', '250000']], '250000');
    const prod = await f.user('prodeng', ['PRODUCTION_MANAGER'], ['ENG']);
    expect((await receiveService(id, '1', prod)).body.code).toBe('NOT_RESPONSIBLE');
  });

  it('barang yang diterima tetap memegang anggaran sampai dipakai', async () => {
    const id = await ordered('Potong', [['TINTA', '8', '100000']], '100000');
    await receiveGoods(id, '6');
    expect(await control('Potong', 'MATERIAL')).toEqual([1000000, 200000, 600000, 0, 200000]);
    const more = await requisition('Potong', [['TINTA', '3', '100000']]);
    expect((await submit(more)).body.code).toBe('BUDGET_EXCEEDED');

    const [issued] = await use('5');
    expect(await control('Potong', 'MATERIAL')).toEqual([1000000, 200000, 100000, 500000, 200000]);
    expect(await balanceOf('PROYEK')).toBe('500000');
    await f.db().run(users.gudangEng, (tx) =>
      f.service(StockPostingService).reverse(tx, users.gudangEng, {
        txnDate: DAY,
        entries: [{ ledgerId: issued!.id, qty: '2' }],
      }),
    );
    expect(await control('Potong', 'MATERIAL')).toEqual([1000000, 200000, 300000, 300000, 200000]);
    await f.expectReconciled();
  });

  it('barang yang diretur ke vendor melepas anggarannya', async () => {
    const id = await ordered('Potong', [['TINTA', '8', '100000']], '100000');
    await receiveGoods(id, '8');
    const [receipt] = (await orderOf(id)).receipts;
    const detail = await get(`goods-receipts/${receipt.id}`, users.gudangEng);
    await ok(
      http(users.gudangEng, 'post', `goods-receipts/${receipt.id}/return`, {
        version: (await orderOf(id)).version,
        reason: 'Rusak',
        lineId: detail.lines[0].id,
        qty: '3',
      }),
    );
    expect(await control('Potong', 'MATERIAL')).toEqual([1000000, 300000, 500000, 0, 200000]);
  });

  it('pemakaian di pekerjaan lain tidak mengurangi stok pekerjaan ini', async () => {
    const id = await ordered('Potong', [['TINTA', '2', '100000']], '100000');
    await receiveGoods(id, '2');
    await use('1', 'Pasang');
    expect(await control('Potong', 'MATERIAL')).toEqual([1000000, 0, 200000, 0, 800000]);
    expect(await control('Pasang', 'MATERIAL')).toEqual([300000, 0, 0, 100000, 200000]);
  });

  it('proyek yang tidak berjalan menolak biaya baru', async () => {
    const id = await ordered('Potong', [['TINTA', '1', '100000']], '100000');
    await receiveGoods(id, '1');
    await f.query(`update engineering.project set status = 'CLOSED'`);
    await expect(use('1')).rejects.toMatchObject({ response: { code: 'PROJECT_CLOSED' } });
    const lem = await f.user('finlem', ['FINANCE'], ['LEM']);
    await http(lem, 'get', `projects/${state.project}/cost-control`).expect(404);
  });
});
