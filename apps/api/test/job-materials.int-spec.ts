import { beforeEach, describe, expect, it } from 'vitest';
import { selling } from './support/sales.ts';
import { stockFixture } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const s = selling(f);
const { http, item, loc, bu, dept, other, users } = f;
const { as, get, make, command, ok, confirmedOrder, jobBody, approveJob } = s;

let opan: SignedInUser;
let job: string;
let child: string;

const at = (id: string) => `jobs/${id}/materials`;
const mats = (id: string, user = as.ppic) => get(at(id), user);
const act = async (id: string, name: string, body: object = {}, user = users.gudang) =>
  http(user, 'post', `${at(id)}/${name}`, { version: (await mats(id)).version, ...body });
const need = async (id: string, code: string) =>
  (await mats(id)).needs.find((row: { item: { id: string } }) => row.item.id === item[code]);
const heldLines = async (id: string, staged: boolean, qty?: string) =>
  (await mats(id)).held
    .filter((row: { staged: boolean }) => row.staged === staged)
    .map((row: { balanceId: string; qty: string }) => ({
      balanceId: row.balanceId,
      qty: qty ?? row.qty,
    }));
const addition = (id: string, code: string, qty: string, user = opan) =>
  http(user, 'post', `jobs/${id}/additions`, { itemId: item[code], qty, reason: 'Kertas rusak' });
const wip = (id: string) =>
  f.number(
    `select coalesce(sum(l.debit - l.credit), 0)::float8::text as n
       from finance.journal_line l join finance.account a on a.id = l.account_id
      where a.code = 'WIP' and l.job_id = $1`,
    [id],
  );
const reserved = (code: string) =>
  f.number(
    `select coalesce(sum(qty_reserved), 0)::float8::text as n
       from inventory.stock_balance where item_id = $1`,
    [item[code]],
  );
/** Dua lot kertas lolos QC. */
const paper = async (lotNo: string, qty: string, cost: string, more: object = {}) => {
  await f.receive('KERTAS', qty, cost, { lotNo, ...more });
  await f.query(`update inventory.item_lot set quality_status = 'PASS' where lot_no = $1`, [lotNo]);
};

beforeEach(async () => {
  opan = await f.user('opan', ['PRODUCTION_OPERATOR'], ['PRT']);
  await s.boxRecipes();
  // BOX 10.000 butuh 10 TINTA; Job turunannya 2.570 LEMBAR butuh 5,64 KERTAS.
  job = await make('jobs', jobBody({ itemId: item.BOX }), as.ppic);
});

describe('material Job', () => {
  it('dipesan, dipindah ke staging, dipakai, dan masuk barang dalam proses', async () => {
    await f.receive('TINTA', '30', '1000');
    expect((await act(job, 'reserve')).body.code).toBe('WRONG_STATUS');
    await approveJob(job);
    expect((await mats(job)).commands).toEqual(['reserve', 'add', 'request']);
    expect((await mats(job, users.gudang)).commands).toEqual(['reserve', 'stage']);
    expect((await mats(job, opan)).commands).toEqual(['issue', 'add']);
    expect((await mats(job, as.dira)).commands).toEqual([]);

    await ok(act(job, 'reserve', {}, as.ppic));
    expect(await need(job, 'TINTA')).toMatchObject({
      qtyRequired: '10',
      qtyReserved: '10',
      qtyStaged: '0',
      qtyShort: '0',
    });
    expect(await need(job, 'LEMBAR')).toMatchObject({
      qtyShort: '2570',
      madeBy: { id: expect.any(String) },
    });
    expect(await reserved('TINTA')).toBe('10');
    expect((await act(job, 'reserve')).body.code).toBe('NOTHING_TO_RESERVE');
    // Belum di staging, jadi belum bisa dipakai.
    expect((await act(job, 'issue', { lines: await heldLines(job, false) }, opan)).body.code).toBe(
      'NOT_HELD',
    );

    await ok(act(job, 'stage', { lines: await heldLines(job, false, '8') }));
    expect(await f.onHand('TINTA', 'PRT-WIP_STAGING')).toBe('8');
    expect(await need(job, 'TINTA')).toMatchObject({ qtyReserved: '2', qtyStaged: '8' });
    expect(await reserved('TINTA')).toBe('10');

    const staged = await heldLines(job, true, '5');
    expect((await act(job, 'issue', { lines: [...staged, ...staged] }, opan)).body.code).toBe(
      'LINES_INVALID',
    );
    expect(
      (await act(job, 'issue', { lines: await heldLines(job, true, '8.1') }, opan)).body.code,
    ).toBe('RESERVATION_EXCEEDS');
    await ok(act(job, 'issue', { lines: staged }, opan));
    expect(await need(job, 'TINTA')).toMatchObject({
      qtyReserved: '2',
      qtyStaged: '3',
      qtyIssued: '5',
      qtyShort: '0',
    });
    expect((await get(`jobs/${job}`)).status).toBe('IN_PROGRESS');
    expect(await wip(job)).toBe('5000');
    expect(await reserved('TINTA')).toBe('5');
    await f.expectReconciled();
  });

  it('pemakaian dikembalikan sebagian dengan nilai aslinya, lalu ke gudang', async () => {
    await f.receive('TINTA', '10', '1000');
    await approveJob(job);
    await ok(act(job, 'reserve'));
    await ok(act(job, 'stage', { lines: await heldLines(job, false) }));
    await ok(act(job, 'issue', { lines: await heldLines(job, true) }, opan));
    await f.receive('TINTA', '10', '3000');
    const [issue] = (await mats(job)).issues;
    expect(issue).toMatchObject({ qty: '10', qtyLeft: '10', item: { id: item.TINTA } });
    const back = (qty: string, ledgerId = issue.ledgerId) =>
      act(job, 'return', { ledgerId, qty }, opan);
    expect((await back('10.5')).body.code).toBe('REVERSAL_EXCEEDS');
    await ok(back('4'));
    expect((await mats(job)).issues[0]).toMatchObject({ qty: '10', qtyLeft: '6' });
    expect(await wip(job)).toBe('6000');
    expect(await need(job, 'TINTA')).toMatchObject({ qtyStaged: '4', qtyIssued: '6' });

    const lines = await heldLines(job, true, '3');
    const to = (code: string) => ({ lines, toLocationId: loc[code], toBinId: null });
    for (const place of ['PRT-HOLD', 'PRT-WIP_STAGING', 'LEM-RM']) {
      expect((await act(job, 'unstage', to(place))).body.code).toBe('PLACE_UNKNOWN');
    }
    await ok(act(job, 'unstage', to('PRT-RM')));
    expect(await need(job, 'TINTA')).toMatchObject({ qtyStaged: '1', qtyShort: '3' });
    expect(await reserved('TINTA')).toBe('1');
    await f.expectReconciled();
  });

  it('memesan lot terlama yang lolos QC lebih dulu, dan hanya di gudang Job', async () => {
    // Yang tidak boleh terpilih justru lebih lama.
    await f.receive('KERTAS', '10', '100', { lotNo: 'L0' });
    await paper('L9', '10', '100', { locationId: loc['PRT-HOLD'] });
    await paper('LX', '10', '100', { locationId: loc['LEM-RM'] });
    await paper('L1', '3', '100');
    await paper('L2', '10', '100');
    await approveJob(job);
    child = (await get(`jobs/${job}`)).children[0].id;
    await ok(act(child, 'reserve'));
    const { held } = await mats(child);
    expect(held.map((row: { lotNo: string; qty: string }) => [row.lotNo, row.qty]).sort()).toEqual([
      ['L1', '3'],
      ['L2', '2.64'],
    ]);
    await ok(
      act(child, 'release', {
        lines: [{ ...held[0], qty: '1' }].map(({ balanceId, qty }) => ({ balanceId, qty })),
      }),
    );
    expect((await need(child, 'KERTAS')).qtyShort).toBe('1');
    // Tidak bisa melepas milik Job lain.
    expect((await act(job, 'release', { lines: await heldLines(child, false) })).body.code).toBe(
      'NOT_HELD',
    );
  });

  it('jasa memakai material customernya, tidak pernah milik customer lain', async () => {
    const stranger = await f.insert('mdm.customer', {
      code: 'C2',
      name: 'Lain',
      payment_term_id: other.term,
    });
    const own = (owner: string, qty: string) =>
      f.post([
        {
          txnType: 'MISC_IN',
          itemId: item.TINTA!,
          qty,
          locationId: loc['PRT-RM']!,
          ownerCustomerId: owner,
          reasonCodeId: f.reason.TOLLIN!,
          reference: 'SJ-1',
        },
      ]);
    await own(stranger, '50');
    await own(other.customer!, '4');
    await f.receive('TINTA', '3', '1000');
    // Job internal tidak menyentuh material customer mana pun.
    await approveJob(job);
    await ok(act(job, 'reserve'));
    expect((await mats(job)).held).toMatchObject([{ owner: null, qty: '3' }]);
    await ok(act(job, 'release', { lines: await heldLines(job, false) }));

    // Job reguler customer itu juga tidak: materialnya hanya dititipkan untuk jasa.
    const goods = await confirmedOrder();
    const regular = await make(
      'jobs',
      jobBody({ source: 'SALES_ORDER', sourceLineId: goods.line }),
      as.ppic,
    );
    await approveJob(regular);
    await ok(act(regular, 'reserve'));
    expect((await mats(regular)).held).toMatchObject([{ owner: null, qty: '3' }]);
    await ok(act(regular, 'release', { lines: await heldLines(regular, false) }));
    await f.receive('TINTA', '27', '1000');

    const order = await confirmedOrder('10000', {}, { salesType: '201' });
    const service = await make(
      'jobs',
      jobBody({ source: 'SALES_ORDER', sourceLineId: order.line }),
      as.ppic,
    );
    await approveJob(service);
    await ok(act(service, 'reserve'));
    const { held } = await mats(service);
    expect(held.map((row: { owner: string; qty: string }) => [row.owner, row.qty]).sort()).toEqual(
      [
        ['Customer', '4'],
        [null, '6'],
      ].sort(),
    );
    await ok(act(service, 'stage', { lines: await heldLines(service, false) }));
    await ok(act(service, 'issue', { lines: await heldLines(service, true) }, opan));
    // Material customer tidak bernilai.
    expect(await wip(service)).toBe('6000');
    // Pemakaian Job lain tidak bisa dikembalikan dari Job ini.
    const [issue] = (await mats(service)).issues;
    expect((await act(job, 'return', { ledgerId: issue.ledgerId, qty: '1' }, opan)).body.code).toBe(
      'DOCUMENT_NOT_FOUND',
    );
    await f.expectReconciled();
  });

  it('dua Job bersamaan tidak memesan stok yang sama', async () => {
    await f.receive('TINTA', '12', '1000');
    const jobs = [job];
    for (let i = 0; i < 3; i++) {
      jobs.push(await make('jobs', jobBody({ itemId: item.BOX }), as.ppic));
    }
    for (const id of jobs) await approveJob(id);
    const results = await Promise.all(jobs.map((id) => act(id, 'reserve')));
    expect(results.some(({ status }) => status === 204)).toBe(true);
    const total = Number(await reserved('TINTA'));
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(12);
    // Dua pemakaian dengan versi yang sama: hanya satu yang tercatat.
    const winner = jobs[results.findIndex(({ status }) => status === 204)]!;
    await ok(act(winner, 'stage', { lines: await heldLines(winner, false) }));
    const { version } = await mats(winner);
    const lines = await heldLines(winner, true, '1');
    const twice = await Promise.all(
      [1, 2].map(() => http(opan, 'post', `${at(winner)}/issue`, { version, lines })),
    );
    expect(twice.map(({ status }) => status).sort()).toEqual([204, 409]);
  });

  it('membatalkan Job melepas pesanannya, kecuali materialnya masih di staging', async () => {
    await f.receive('TINTA', '10', '1000');
    await paper('L1', '10', '100');
    await approveJob(job);
    child = (await get(`jobs/${job}`)).children[0].id;
    await ok(act(job, 'reserve'));
    await ok(act(child, 'reserve'));
    await ok(act(child, 'stage', { lines: await heldLines(child, false) }));
    const cancel = () => command(`jobs/${job}`, 'cancel', { reason: 'Batal' }, as.ppic);
    expect((await cancel()).body.code).toBe('WRONG_STATUS');
    await ok(
      act(child, 'unstage', {
        lines: await heldLines(child, true),
        toLocationId: loc['PRT-RM'],
        toBinId: null,
      }),
    );
    await ok(cancel());
    expect(await reserved('TINTA')).toBe('0');
    expect((await mats(job)).commands).toEqual([]);
    expect((await act(job, 'reserve')).body.code).toBe('WRONG_STATUS');
  });

  it('hanya user yang ditugaskan di BU Job', async () => {
    await approveJob(job);
    const lem = await f.user('lemwh', ['WAREHOUSE'], ['LEM']);
    const { version } = await mats(job);
    await http(lem, 'get', at(job)).expect(404);
    await http(lem, 'post', `${at(job)}/reserve`, { version }).expect(403);
  });
});

describe('tambahan material di luar recipe', () => {
  beforeEach(async () => {
    await approveJob(job);
    child = (await get(`jobs/${job}`)).children[0].id;
  });

  it('kertas ke Direktur, dan menambah kebutuhan setelah disetujui', async () => {
    const created = await addition(child, 'KERTAS', '2');
    expect(created.body).toMatchObject({
      docNo: expect.stringMatching(/^XM-PRT-\d{4}-0001$/),
    });
    const { id } = created.body;
    expect((await need(child, 'KERTAS')).qtyRequired).toBe('5.64');
    expect((await f.approve(id, as.mgr)).status).toBe(404);
    expect(await get(`material-additions/${id}`, opan)).toMatchObject({
      status: 'SUBMITTED',
      withdrawable: true,
      job: { id: child },
      approvals: expect.any(Array),
    });
    expect((await get(`material-additions/${id}`, as.dira)).withdrawable).toBe(false);
    await ok(f.approve(id, as.dira));
    expect((await need(child, 'KERTAS')).qtyRequired).toBe('7.64');
    expect((await mats(child)).additions).toMatchObject([{ id, status: 'APPROVED', qty: '2' }]);
  });

  it('selain kertas ke Manajer Produksi, dan item baru menjadi baris baru', async () => {
    const { id } = (await addition(job, 'OLI', '3')).body;
    expect((await f.approve(id, as.dira)).status).toBe(404);
    await ok(f.approve(id, as.mgr));
    expect(await need(job, 'OLI')).toMatchObject({ qtyRequired: '3', qtyShort: '3' });
    expect((await mats(job)).needs).toHaveLength(3);
  });

  it('yang ditolak atau ditarik tidak menambah kebutuhan', async () => {
    const { id } = (await addition(job, 'OLI', '3')).body;
    await ok(http(opan, 'post', `material-additions/${id}/withdraw`) as never);
    expect((await mats(job)).additions).toMatchObject([{ status: 'WITHDRAWN' }]);
    const second = (await addition(job, 'OLI', '3')).body.id;
    const inbox = (await http(as.mgr, 'get', 'approvals/inbox')).body;
    const step = inbox.find((row: { docId: string }) => row.docId === second);
    await ok(
      http(as.mgr, 'post', `approvals/steps/${step.stepId}/reject`, {
        reason: 'Tidak perlu',
      }) as never,
    );
    expect((await mats(job)).needs).toHaveLength(2);
  });

  it('ditolak untuk barang yang dibuat, item bukan stok, BU lain, dan Job yang batal', async () => {
    expect((await addition(job, 'BOX', '1')).body.code).toBe('ITEM_INVALID');
    expect((await addition(job, 'JASA', '1')).body.code).toBe('ITEM_INVALID');
    const lem = await f.user('lemop', ['PRODUCTION_OPERATOR'], ['LEM']);
    await addition(job, 'OLI', '1', lem).expect(403);
    const { id } = (await addition(job, 'OLI', '1')).body;
    await ok(command(`jobs/${job}`, 'cancel', { reason: 'Batal' }, as.ppic));
    expect((await addition(job, 'OLI', '1')).body.code).toBe('WRONG_STATUS');
    expect((await f.approve(id, as.mgr)).body.code).toBe('WRONG_STATUS');
  });
});

describe('Purchase Requisition untuk Job', () => {
  const body = (more: object = {}) => ({
    departmentId: dept.PRT,
    warehouseId: other['WH-PRT'],
    needDate: '2099-01-01',
    purpose: 'Material Job',
    jobId: job,
    lines: [{ itemId: item.TINTA, qty: '10', estPrice: '1000', notes: null }],
    ...more,
  });

  it('PPIC meminta kekurangan Job yang berjalan di BU itu', async () => {
    await f.join(as.ppic, 'PRT');
    const send = (more: object = {}) => http(as.ppic, 'post', 'purchase-requisitions', body(more));
    expect((await send()).body.code).toBe('JOB_INVALID');
    await approveJob(job);
    const { id, docNo } = (await send()).body;
    expect((await get(`purchase-requisitions/${id}`, as.ppic)).job).toMatchObject({ id: job });
    expect(await mats(job)).toMatchObject({ requisitions: [{ id, docNo }] });
    expect(await need(job, 'TINTA')).toMatchObject({ qtyShort: '10', qtyRequested: '10' });
    await f.query(`update production.job set business_unit_id = $2 where id = $1`, [job, bu.LEM]);
    expect((await send()).body.code).toBe('JOB_INVALID');
  });
});

describe('akun barang dalam proses', () => {
  it('satu akun per BU, tanpa kategori item', async () => {
    const send = (itemCategoryId: string | null) =>
      http(users.fina, 'post', 'posting-rules', {
        purpose: 'WIP',
        accountId: f.account.WIP,
        reasonCodeId: null,
        itemCategoryId,
        businessUnitId: bu.LEM,
      });
    expect((await send(other.plain!)).body.code).toBe('CATEGORY_NOT_APPLICABLE');
    expect((await send(null)).status).toBe(204);
  });
});
