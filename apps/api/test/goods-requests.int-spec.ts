import { beforeEach, describe, expect, it } from 'vitest';
import { stockFixture } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const { http, item, loc, users, dept, other } = f;

let dewi: SignedInUser;
let spv: SignedInUser;

beforeEach(async () => {
  dewi = await f.user('dewi', ['DEPT_USER'], ['PRT']);
  spv = await f.user('supri', ['DEPT_SUPERVISOR'], ['PRT']);
  await f.join(dewi, 'PRT');
  await f.join(spv, 'PRT');
});

const balanceOf = (code = 'TINTA', location = 'PRT-RM') =>
  f.number(
    'select id::text as n from inventory.stock_balance where item_id = $1 and location_id = $2',
    [item[code], loc[location]],
  );

/** Pembantu untuk satu jenis dokumen. */
const documents = (path: string) => {
  const detail = async (id: string, as: SignedInUser = dewi) =>
    (await http(as, 'get', `${path}/${id}`).expect(200)).body;
  return {
    detail,
    create: async (body: object, as: SignedInUser = dewi): Promise<string> => {
      const response = await http(as, 'post', path, body);
      expect(response.body).toMatchObject({ id: expect.any(String) });
      return response.body.id;
    },
    command: async (id: string, name: string, as: SignedInUser = dewi, body: object = {}) =>
      http(as, 'post', `${path}/${id}/${name}`, {
        version: (await detail(id)).version,
        ...body,
      }),
  };
};

describe('permintaan barang', () => {
  const doc = documents('issue-requests');
  const body = (changes: object = {}) => ({
    departmentId: dept.PRT,
    warehouseId: other['WH-PRT'],
    needDate: null,
    purpose: 'Ganti bearing mesin',
    lines: [{ itemId: item.TINTA, qtyRequested: '10', oldPartReturn: true, notes: null }],
    ...changes,
  });
  const approved = async (changes: object = {}) => {
    const id = await doc.create(body(changes));
    await doc.command(id, 'submit').then(({ status }) => expect(status).toBe(204));
    await f.approve(id, spv).then(({ status }) => expect(status).toBe(204));
    return id;
  };
  const issue = async (id: string, qty: string, as = users.gudang) => {
    const { lines } = await doc.detail(id);
    return doc.command(id, 'issue', as, {
      lines: [{ lineId: lines[0].id, balanceId: await balanceOf(), qty }],
    });
  };

  it('REQ-5.14, 5.16, 5.17, 5.18: disetujui supervisor, dikeluarkan bertahap sampai penuh', async () => {
    await f.receive('TINTA', '100', '50');
    const id = await doc.create(body());
    expect(await doc.detail(id)).toMatchObject({ status: 'DRAFT', commands: ['update', 'submit'] });
    await doc.command(id, 'submit');
    expect((await issue(id, '1')).body.code).toBe('WRONG_STATUS');
    await f.approve(id, spv);

    expect((await issue(id, '4')).status).toBe(204);
    expect(await doc.detail(id)).toMatchObject({
      status: 'APPROVED',
      lines: [{ qtyIssued: '4' }],
    });
    expect((await issue(id, '6.1')).body.code).toBe('ISSUE_EXCEEDS');
    expect((await issue(id, '6')).status).toBe(204);
    expect((await doc.detail(id)).status).toBe('ISSUED');
    expect(await f.onHand('TINTA', 'PRT-RM')).toBe('90');
    expect(
      await f.number(
        `select sum(debit)::float8::text as n from finance.journal_line
          where department_id = $1 and account_id = $2`,
        [dept.PRT, f.account.BEBAN],
      ),
    ).toBe('500');
    await f.expectReconciled();
  });

  it('dua pengeluaran bersamaan tidak melebihi permintaan', async () => {
    await f.receive('TINTA', '100', '50');
    const id = await approved();
    const { version, lines } = await doc.detail(id);
    const line = { lineId: lines[0].id, balanceId: await balanceOf(), qty: '6' };
    const results = await Promise.all(
      [1, 2].map(() =>
        http(users.gudang, 'post', `issue-requests/${id}/issue`, { version, lines: [line] }),
      ),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([204, 409]);
    expect(await f.onHand('TINTA', 'PRT-RM')).toBe('94');
  });

  it('REQ-5.7: stok milik customer ditolak, begitu juga stok item atau gudang lain', async () => {
    await f.receive('OLI', '100', '50');
    await f.receive('TINTA', '100', '50', { locationId: loc['LEM-RM']! });
    await f.post([
      {
        txnType: 'MISC_IN',
        itemId: item.TINTA!,
        qty: '5',
        locationId: loc['PRT-RM']!,
        reasonCodeId: f.reason.TOLLIN,
        ownerCustomerId: other.customer,
        reference: 'SJ',
      },
    ]);
    const id = await approved();
    const { lines } = await doc.detail(id);
    const take = async (balanceId: string) =>
      (
        await doc.command(id, 'issue', users.gudang, {
          lines: [{ lineId: lines[0].id, balanceId, qty: '1' }],
        })
      ).body.code;
    expect(await take(await balanceOf())).toBe('CUSTOMER_STOCK');
    expect(await take(await balanceOf('OLI'))).toBe('STOCK_MISMATCH');
    expect(await take(await balanceOf('TINTA', 'LEM-RM'))).toBe('STOCK_MISMATCH');
  });

  it('pengeluaran bisa dibatalkan sebagian, dan permintaannya terbuka lagi', async () => {
    await f.receive('TINTA', '100', '50');
    const id = await approved();
    await issue(id, '10');
    const { issues } = await doc.detail(id);
    expect(issues).toMatchObject([{ qty: '10' }]);
    const undo = (qty: string) =>
      doc.command(id, 'reverse-issue', users.gudang, {
        transactionId: issues[0].id,
        qty,
        reason: 'Kelebihan',
      });
    expect((await undo('3')).status).toBe(204);
    expect(await doc.detail(id)).toMatchObject({
      status: 'APPROVED',
      lines: [{ qtyIssued: '7' }],
      issues: [{ qty: '7' }],
    });
    expect((await undo('8')).body.code).toBe('REVERSAL_EXCEEDS');
    await f.expectReconciled();
  });

  it('REQ-5.19: sparepart bekas masuk tanpa nilai, tidak melebihi yang dikeluarkan', async () => {
    await f.receive('TINTA', '100', '50');
    const id = await approved();
    await issue(id, '4');
    const { lines } = await doc.detail(id);
    const back = (qty: string, location = 'PRT-SPAREPART_2ND') =>
      doc.command(id, 'return-old-part', users.gudang, {
        lineId: lines[0].id,
        qty,
        locationId: loc[location],
        binId: null,
        lotNo: null,
        reference: 'BA-1',
      });
    expect((await back('5')).body.code).toBe('OLD_PART_EXCEEDS');
    expect((await back('1', 'PRT-RM')).body.code).toBe('PLACE_UNKNOWN');
    expect((await back('4')).status).toBe(204);
    expect(await f.onHand('TINTA', 'PRT-SPAREPART_2ND')).toBe('4');
    const { lines: after, issues } = await doc.detail(id);
    expect(after).toMatchObject([{ qtyOldReturned: '4' }]);
    const undo = { transactionId: issues[0].id, qty: '1', reason: 'Salah' };
    expect((await doc.command(id, 'reverse-issue', users.gudang, undo)).body.code).toBe(
      'OLD_PART_ALREADY_RETURNED',
    );
    await f.expectReconciled();
  });

  it('sisa bisa ditutup pengaju atau gudang, bukan orang lain', async () => {
    const id = await approved();
    const rina = await f.user('rina', ['DEPT_USER'], ['PRT']);
    await f.join(rina, 'PRT');
    expect((await doc.command(id, 'close', rina)).body.code).toBe('NOT_REQUESTER');
    expect((await doc.command(id, 'close', users.gudangEng)).body.code).toBe('BU_FORBIDDEN');
    expect((await doc.command(id, 'close', users.gudang)).status).toBe(204);
    expect(await doc.detail(id)).toMatchObject({ status: 'CLOSED', commands: [] });
  });

  it('hanya untuk departemen sendiri, gudang di BU-nya, dan departemen yang punya supervisor', async () => {
    const attempt = async (changes: object) =>
      (await http(dewi, 'post', 'issue-requests', body(changes))).body.code;
    expect(await attempt({ departmentId: dept.LEM })).toBe('DEPARTMENT_FORBIDDEN');
    expect(await attempt({ warehouseId: other['WH-LEM'] })).toBe('BU_FORBIDDEN');
    const line = body().lines[0];
    expect(await attempt({ lines: [line, line] })).toBe('ITEM_DUPLICATE');
    expect(await attempt({ lines: [{ ...line, itemId: item.JASA }] })).toBe('ITEM_NOT_STOCKABLE');

    const both = await f.user('beni', ['DEPT_USER'], ['PRT', 'LEM']);
    await f.join(both, 'LEM');
    const cross = body({ departmentId: dept.LEM });
    expect((await http(both, 'post', 'issue-requests', cross)).body.code).toBe(
      'WAREHOUSE_UNIT_MISMATCH',
    );
    const id = await doc.create({ ...cross, warehouseId: other['WH-LEM'] }, both);
    const submitted = await http(both, 'post', `issue-requests/${id}/submit`, { version: 1 });
    expect(submitted.body.code).toBe('NO_SUPERVISOR');
  });

  it('terlihat oleh departemen dan gudangnya; approver pengganti bisa membukanya', async () => {
    const id = await doc.create(body());
    await http(users.gudang, 'get', `issue-requests/${id}`).expect(404);
    await doc.command(id, 'submit');
    await http(users.gudang, 'get', `issue-requests/${id}`).expect(200);
    await http(users.gudangEng, 'get', `issue-requests/${id}`).expect(404);
    const substitute = await f.user('sinta', ['DEPT_SUPERVISOR'], ['PRT']);
    await http(substitute, 'get', `issue-requests/${id}`).expect(404);
    expect((await f.approve(id, substitute)).status).not.toBe(204);
    await f.query(
      `insert into workflow.approval_delegation
         (organization_id, delegator_id, delegate_id, starts_on, ends_on)
       select organization_id, $1, $2, current_date - 1, current_date + 1
         from core.app_user where id = $1`,
      [spv.userId, substitute.userId],
    );
    await http(substitute, 'get', `issue-requests/${id}`).expect(200);
    expect((await f.approve(id, substitute)).status).toBe(204);
  });
});

describe('peminjaman tools', () => {
  const doc = documents('tool-loans');
  const body = async (changes: object = {}) => ({
    departmentId: dept.PRT,
    borrowerName: 'Budi',
    plannedReturnDate: '2099-01-05',
    lines: [{ balanceId: await balanceOf(), qty: '2', conditionNote: 'Baik' }],
    ...changes,
  });
  const approved = async (changes: object = {}) => {
    const id = await doc.create(await body(changes));
    await doc.command(id, 'submit');
    await f.approve(id, spv);
    return id;
  };

  it('REQ-5.20, 5.21: diserahkan dan kembali tanpa jurnal', async () => {
    await f.receive('TINTA', '10', '50');
    const id = await approved();
    expect((await doc.command(id, 'return', users.gudang, { note: null })).body.code).toBe(
      'WRONG_STATUS',
    );
    expect((await doc.command(id, 'lend', users.gudang)).status).toBe(204);
    expect(await f.onHand('TINTA', 'PRT-DEPT_LOAN')).toBe('2');
    expect((await doc.command(id, 'lend', users.gudang)).body.code).toBe('WRONG_STATUS');
    expect((await doc.command(id, 'cancel')).body.code).toBe('WRONG_STATUS');
    const back = await doc.command(id, 'return', users.gudang, { note: 'Lengkap' });
    expect(back.status).toBe(204);
    expect(await doc.detail(id)).toMatchObject({
      status: 'RETURNED',
      returnNote: 'Lengkap',
      actualReturnDate: expect.stringMatching(/^\d{4}-/),
      commands: [],
    });
    expect(await f.onHand('TINTA', 'PRT-RM')).toBe('10');
    expect(await f.number('select count(*)::text as n from finance.journal')).toBe('1');
    await f.expectReconciled();
  });

  it('REQ-5.22: yang lewat tanggal rencana ditandai terlambat', async () => {
    await f.receive('TINTA', '10', '50');
    const late = await approved({ plannedReturnDate: '2020-01-05' });
    const listed = async () => (await http(dewi, 'get', 'tool-loans?overdue=true')).body.total;
    expect(await listed()).toBe(0);
    await doc.command(late, 'lend', users.gudang);
    await doc.command(await approved(), 'lend', users.gudang);
    expect(await listed()).toBe(1);
    expect((await doc.detail(late)).overdue).toBe(true);
  });

  it('bisa dibatalkan sebelum diserahkan, dan hanya memakai stok perusahaan di BU-nya', async () => {
    await f.receive('TINTA', '10', '50');
    const id = await approved();
    expect((await doc.command(id, 'cancel')).status).toBe(204);
    await f.receive('TINTA', '10', '50', { locationId: loc['LEM-RM']! });
    const foreign = await body({
      lines: [{ balanceId: await balanceOf('TINTA', 'LEM-RM'), qty: '1', conditionNote: null }],
    });
    expect((await http(dewi, 'post', 'tool-loans', foreign)).body.code).toBe('BU_FORBIDDEN');
  });
});
