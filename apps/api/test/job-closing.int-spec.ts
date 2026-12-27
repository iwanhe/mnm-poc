import { beforeEach, describe, expect, it } from 'vitest';
import { StockPostingService } from '../src/modules/inventory/stock-posting.service.ts';
import { selling } from './support/sales.ts';
import { DAY, stockFixture } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const s = selling(f);
const { http, item, loc, reason, users, balanceOf } = f;
const { as, get, make, ok, jobBody, approveJob } = s;

let opan: SignedInUser;
let job: string;
let lot: string;

const act = async (id: string, name: string, body: object = {}, user = users.fina) =>
  http(user, 'post', `jobs/${id}/${name}`, {
    version: (await get(`jobs/${id}`)).version,
    ...body,
  });
const report = async (id: string, more: object) => {
  const { operations } = await get(`jobs/${id}/production`);
  const response = await http(opan, 'post', `jobs/${id}/reports`, {
    operationId: operations.at(-1).id,
    reportDate: DAY,
    shift: 1,
    qtyGood: '0',
    qtyReject: '0',
    machineHours: '0',
    labourHours: '0',
    notes: null,
    sideOutputs: [],
    ...more,
  });
  expect(response.body).toMatchObject({ id: expect.any(String) });
  return response.body.id as string;
};
const receive = (id: string, qty: string, lotNo: string | null) =>
  act(id, 'outputs', { qty, lotNo, locationId: loc['PRT-FG'], binId: null }, users.gudang);
const complete = (id: string) => act(id, 'complete', {}, as.mgr);
const cost = (id: string, user = users.fina) => get(`jobs/${id}/cost`, user);
const actualOf = async (id: string, type: string) =>
  (await cost(id)).lines.find((row: { costType: string }) => row.costType === type).actual;
const use = (qty: string, jobId: string | null, code = 'LEMBAR') =>
  f.post([
    {
      txnType: jobId ? 'ISSUE' : 'MISC_OUT',
      itemId: item[code]!,
      qty,
      locationId: loc['PRT-FG']!,
      lotId: code === 'LEMBAR' ? lot : null,
      ...(jobId ? { jobId } : { reasonCodeId: reason.ADJ! }),
    },
  ]);
const stockValue = () =>
  f.number(
    `select total_value::float8::text as n from inventory.item_valuation where item_id = $1`,
    [item.LEMBAR],
  );
/** Job BOX yang masih berjalan. */
const otherJob = async () => {
  const id = await make('jobs', jobBody({ itemId: item.BOX, qty: '100' }), as.ppic);
  await approveJob(id);
  return id;
};
const reopen = async (id = job) => {
  await ok(act(id, 'reopen', { reason: 'Tagihan vendor menyusul' }));
  return f.approve(id, as.dira);
};

/**
 * Job 100 LEMBAR yang sudah selesai. Estimasinya 310.625: 0,7 KERTAS x 50.000, cetak 0,525 jam x
 * 450.000, dan 1,575 jam orang x 25.000. Aktualnya 500.000, jadi selisihnya 189.375.
 */
beforeEach(async () => {
  opan = await f.user('opan', ['PRODUCTION_OPERATOR'], ['PRT']);
  await s.boxRecipes();
  await f.query('update mdm.item set lot_control = true where id = $1', [item.LEMBAR]);
  await f.receive('KERTAS', '100', '50000', { lotNo: 'K1' });
  await f.receive('TINTA', '100', '1000');
  job = await make('jobs', jobBody({ itemId: item.LEMBAR, qty: '100' }), as.ppic);
  await approveJob(job);
  await report(job, { qtyGood: '100', machineHours: '1', labourHours: '2' });
  await ok(receive(job, '100', 'A-1'));
  lot = await f.number(`select id::text as n from inventory.item_lot where lot_no = 'A-1'`);
});

describe('menutup Job', () => {
  it('membagi selisih biaya ke stok, Job pemakai, dan HPP menurut qty', async () => {
    const box = await otherJob();
    await use('40', box);
    await use('10', null);
    expect(await cost(job)).toMatchObject({
      estimate: '310625.00',
      actual: '500000.00',
      received: '310625.00',
      wip: '189375.00',
      closing: null,
      commands: [],
    });
    expect((await act(job, 'close')).body.code).toBe('WRONG_STATUS');
    await ok(complete(job));
    expect((await cost(job)).commands).toEqual(['close']);
    await ok(act(job, 'close'));

    expect(await balanceOf('WIP', job)).toBe('0');
    // 50 di stok, 40 di Job BOX, dan 10 sudah keluar.
    expect(await stockValue()).toBe('250000');
    expect(await balanceOf('WIP', box)).toBe('200000');
    expect(await balanceOf('HPP')).toBe('18937.5');
    expect(await cost(job)).toMatchObject({
      actual: '500000.00',
      received: '310625.00',
      wip: '0.00',
      closing: {
        variance: '189375.00',
        stockAmount: '94687.50',
        otherJobAmount: '75750.00',
        cogsAmount: '18937.50',
        reopenReason: null,
      },
      commands: ['reopen'],
    });
    // Selisihnya menjadi biaya bahan di Job pemakai.
    expect(await cost(box)).toMatchObject({ actual: '200000.00', wip: '200000.00' });
    expect(await actualOf(box, 'OTHER')).toBe('200000.00');
    expect((await get(`jobs/${job}`)).status).toBe('CLOSED');
    await f.expectReconciled();
  });

  it('biaya dirinci per jenis, dan jumlahnya sama dengan WIP', async () => {
    const paper = async (txnType: 'ISSUE') =>
      f.post([
        {
          txnType,
          itemId: item.KERTAS!,
          qty: '2',
          locationId: loc['PRT-RM']!,
          lotId: await f.number(`select id::text as n from inventory.item_lot where lot_no = 'K1'`),
          jobId: job,
          alsoStatuses: ['QUARANTINE'],
        },
      ]);
    const [issued] = await paper('ISSUE');
    await f.db().run(users.gudang, (tx) =>
      f.service(StockPostingService).reverse(tx, users.gudang, {
        txnDate: DAY,
        entries: [{ ledgerId: issued!.id, qty: '0.5' }],
      }),
    );
    const seen = await cost(job);
    expect(
      Object.fromEntries(
        seen.lines.map((row: { costType: string; estimate: string; actual: string }) => [
          row.costType,
          [row.estimate, row.actual],
        ]),
      ),
    ).toEqual({
      PAPER: ['35000.00', '75000.00'],
      INK: ['0.00', '0.00'],
      PLATE: ['0.00', '0.00'],
      OTHER: ['0.00', '0.00'],
      LABOUR: ['39375.00', '50000.00'],
      MACHINE: ['210000.00', '400000.00'],
      SUBCON: ['0.00', '0.00'],
      OVERHEAD: ['26250.00', '50000.00'],
    });
    expect(Number(seen.actual) - Number(seen.received)).toBe(Number(seen.wip));
    expect(await balanceOf('WIP', job)).toBe(String(Number(seen.wip)));
    const cancelled = await report(job, { machineHours: '1' });
    const { reports } = await get(`jobs/${job}/production`);
    await http(opan, 'post', `production-reports/${cancelled}/cancel`, {
      version: reports[0].version,
      reason: 'Salah',
    }).expect(204);
    expect((await cost(job)).actual).toBe(seen.actual);
  });

  it('bagian lot yang ditahan setelah dipecah tetap dihitung sebagai stok', async () => {
    await f.post([
      {
        txnType: 'TRANSFER_OUT',
        itemId: item.LEMBAR!,
        qty: '30',
        locationId: loc['PRT-FG']!,
        lotId: lot,
        to: { locationId: loc['PRT-HOLD']!, heldLotNo: 'A-1-R' },
      },
    ]);
    await ok(complete(job));
    await ok(act(job, 'close'));
    expect(await stockValue()).toBe('500000');
    expect(await balanceOf('HPP')).toBe('0');
    await f.expectReconciled();
  });

  it('stok dari lot Job lain tidak ikut dihitung', async () => {
    const second = await make('jobs', jobBody({ itemId: item.LEMBAR, qty: '100' }), as.ppic);
    await approveJob(second);
    await report(second, { qtyGood: '100', machineHours: '1' });
    await ok(receive(second, '100', 'A-2'));
    lot = await f.number(`select id::text as n from inventory.item_lot where lot_no = 'A-2'`);
    await use('100', null);
    await ok(complete(second));
    await ok(act(second, 'close'));
    expect((await cost(second)).closing).toMatchObject({
      stockAmount: '0.00',
      cogsAmount: '139375.00',
    });
  });

  it('biaya di bawah estimasi mengurangi nilai stok', async () => {
    const cheap = await make('jobs', jobBody({ itemId: item.LEMBAR, qty: '100' }), as.ppic);
    await approveJob(cheap);
    await report(cheap, { qtyGood: '100' });
    await ok(receive(cheap, '100', 'A-2'));
    await ok(complete(cheap));
    await ok(act(cheap, 'close'));
    expect((await cost(cheap)).closing).toMatchObject({
      variance: '-310625.00',
      stockAmount: '-310625.00',
      cogsAmount: '0.00',
    });
    expect(await stockValue()).toBe('310625');
    expect(await balanceOf('WIP', cheap)).toBe('0');
    await f.expectReconciled();
  });

  it('nilai stok tidak pernah negatif; sisanya masuk selisih harga', async () => {
    const cheap = await make('jobs', jobBody({ itemId: item.LEMBAR, qty: '100' }), as.ppic);
    await approveJob(cheap);
    await report(cheap, { qtyGood: '100' });
    await ok(receive(cheap, '100', 'A-2'));
    await use('100', null);
    await f.query(`update inventory.item_valuation set total_value = 1000 where item_id = $1`, [
      item.LEMBAR,
    ]);
    await ok(complete(cheap));
    await ok(act(cheap, 'close'));
    expect(await stockValue()).toBe('0');
    expect(await balanceOf('SELISIH')).toBe('-309625');
    expect(await balanceOf('WIP', cheap)).toBe('0');
  });

  it('Job tanpa hasil menjadi HPP seluruhnya', async () => {
    const failed = await make('jobs', jobBody({ itemId: item.LEMBAR, qty: '10' }), as.ppic);
    await approveJob(failed);
    await report(failed, { qtyReject: '10', machineHours: '1' });
    await ok(complete(failed));
    await ok(act(failed, 'close'));
    expect(await balanceOf('HPP')).toBe('450000');
    expect(await balanceOf('WIP', failed)).toBe('0');
  });

  it('pembulatan tidak meninggalkan sisa', async () => {
    const odd = await make('jobs', jobBody({ itemId: item.LEMBAR, qty: '3' }), as.ppic);
    await approveJob(odd);
    await report(odd, { qtyGood: '3', machineHours: '0.123', labourHours: '0.0004' });
    for (const lotNo of ['B-1', 'B-2', 'B-3']) await ok(receive(odd, '1', lotNo));
    await ok(complete(odd));
    await ok(act(odd, 'close'));
    expect((await cost(odd)).closing).toMatchObject({ cogsAmount: '0.00', otherJobAmount: '0.00' });
    expect(await balanceOf('WIP', odd)).toBe('0');
    await f.expectReconciled();
  });

  it('Job turunan ditutup lebih dulu, dan selisihnya ikut ke Job induk', async () => {
    await f.query('update mdm.item set lot_control = false where id = $1', [item.LEMBAR]);
    const parent = await otherJob();
    const child = (await get(`jobs/${parent}`)).children[0];
    const made = String(Number(child.qty));
    await report(child.id, { qtyGood: made, machineHours: '1' });
    await ok(receive(child.id, made, null));
    lot = null as never;
    await use(made, parent);
    await ok(complete(child.id));
    await report(parent, { qtyGood: '100' });
    await ok(complete(parent));
    expect((await act(parent, 'close')).body.message).toContain('Tutup dulu Job turunan');
    const before = await stockValue();
    await ok(act(child.id, 'close'));
    // Stok LEMBAR dari Job lain tidak ikut menanggung selisihnya.
    const { closing } = await cost(child.id);
    expect(closing.otherJobAmount).toBe(closing.variance);
    expect(await stockValue()).toBe(before);
    expect((await act(parent, 'close')).body.message).toContain('belum diterima');
    await ok(act(parent, 'resume', {}, as.mgr));
    await ok(receive(parent, '100', null));
    await ok(complete(parent));
    await ok(act(parent, 'close'));
    expect(await balanceOf('WIP', parent)).toBe('0');
    expect(await balanceOf('WIP', child.id)).toBe('0');
    await f.expectReconciled();
  });

  it('Job yang ditutup tidak menerima biaya lagi', async () => {
    await ok(complete(job));
    expect((await act(job, 'close', { version: 1 })).body.code).toBe('VERSION_CONFLICT');
    await ok(act(job, 'close'));
    expect((await act(job, 'close')).body.code).toBe('WRONG_STATUS');
    expect((await act(job, 'resume', {}, as.mgr)).body.code).toBe('WRONG_STATUS');
    await expect(
      f.post([
        {
          txnType: 'ISSUE',
          itemId: item.TINTA!,
          qty: '1',
          locationId: loc['PRT-RM']!,
          jobId: job,
        },
      ]),
    ).rejects.toMatchObject({ response: { code: 'JOB_CLOSED' } });
  });

  it('hanya Finance di BU Job, dan biayanya tidak terlihat oleh Produksi', async () => {
    await ok(complete(job));
    const lem = await f.user('finlem', ['FINANCE'], ['LEM']);
    const { version } = await get(`jobs/${job}`);
    await http(lem, 'post', `jobs/${job}/close`, { version }).expect(403);
    await http(lem, 'get', `jobs/${job}/cost`).expect(404);
    await http(as.mgr, 'get', `jobs/${job}/cost`).expect(403);
    expect((await cost(job, as.dira)).commands).toEqual([]);
  });

  it('dua penutupan bersamaan hanya satu yang berhasil', async () => {
    await ok(complete(job));
    const { version } = await get(`jobs/${job}`);
    const results = await Promise.all(
      [1, 2, 3].map(() => http(users.fina, 'post', `jobs/${job}/close`, { version })),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([204, 409, 409]);
    expect(await balanceOf('WIP', job)).toBe('0');
  });
});

describe('membuka kembali Job', () => {
  beforeEach(async () => {
    const box = await otherJob();
    await use('40', box);
    await use('10', null);
    await ok(complete(job));
    await ok(act(job, 'close'));
  });

  it('membalik penutupannya setelah disetujui Direktur, lalu bisa ditutup lagi', async () => {
    await ok(act(job, 'reopen', { reason: 'Tagihan vendor menyusul' }));
    expect(await cost(job)).toMatchObject({
      closing: { reopenReason: 'Tagihan vendor menyusul' },
      commands: ['withdraw'],
    });
    expect((await act(job, 'reopen', { reason: 'Lagi' })).body.code).toBe('ALREADY_SUBMITTED');
    expect((await get(`jobs/${job}`)).status).toBe('CLOSED');
    await ok(f.approve(job, as.dira));
    expect((await get(`jobs/${job}`)).status).toBe('COMPLETED');
    expect(await balanceOf('WIP', job)).toBe('189375');
    expect(await balanceOf('HPP')).toBe('0');
    expect(await stockValue()).toBe('155312.5');
    expect((await get(`jobs/${job}`, as.dira)).approvals).toHaveLength(2);
    await f.expectReconciled();

    await ok(act(job, 'resume', {}, as.mgr));
    await report(job, { machineHours: '1' });
    await ok(complete(job));
    await ok(act(job, 'close'));
    // Aktual 950.000; separuhnya masih di stok.
    expect(await stockValue()).toBe('475000');
    expect(await balanceOf('WIP', job)).toBe('0');
    await f.expectReconciled();
  });

  it('stok yang sudah keluar tidak membuat nilai persediaan salah', async () => {
    await use('50', null);
    await ok(reopen());
    expect(await stockValue()).toBe('0');
    expect(await balanceOf('WIP', job)).toBe('189375');
    await ok(act(job, 'close'));
    expect(await balanceOf('WIP', job)).toBe('0');
    await f.expectReconciled();
  });

  it('pengurangan nilai yang dibalik saat stoknya habis masuk selisih harga', async () => {
    const cheap = await make('jobs', jobBody({ itemId: item.LEMBAR, qty: '100' }), as.ppic);
    await approveJob(cheap);
    await report(cheap, { qtyGood: '100' });
    await ok(receive(cheap, '100', 'A-2'));
    await ok(complete(cheap));
    await ok(act(cheap, 'close'));
    await use('50', null);
    lot = await f.number(`select id::text as n from inventory.item_lot where lot_no = 'A-2'`);
    await use('100', null);
    await ok(reopen(cheap));
    expect(await stockValue()).toBe('0');
    expect(await balanceOf('WIP', cheap)).toBe('-310625');
    await f.expectReconciled();
  });

  it('bisa ditolak atau ditarik tanpa mengubah penutupannya', async () => {
    await ok(act(job, 'reopen', { reason: 'Keliru' }));
    await ok(act(job, 'reopen/withdraw'));
    expect(await cost(job)).toMatchObject({
      closing: { reopenReason: null },
      commands: ['reopen'],
    });
    expect(await balanceOf('WIP', job)).toBe('0');
  });

  it('hanya di bulan yang sama dengan penutupannya', async () => {
    const back = () =>
      f.query(
        `update production.job_closing set closing_date = closing_date - 40 where job_id = $1`,
        [job],
      );
    await ok(act(job, 'reopen', { reason: 'Telat' }));
    await back();
    expect((await f.approve(job, as.dira)).body.code).toBe('REOPEN_EXPIRED');
    await ok(act(job, 'reopen/withdraw'));
    expect((await cost(job)).commands).toEqual([]);
    expect((await act(job, 'reopen', { reason: 'Telat' })).body.code).toBe('REOPEN_EXPIRED');
  });
});
