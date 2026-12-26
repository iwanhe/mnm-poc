import { beforeEach, describe, expect, it } from 'vitest';
import { stockFixture } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const { http, item, users, dept, other } = f;

let dewi: SignedInUser;
let spv: SignedInUser;
let dira: SignedInUser;
let proc: SignedInUser;

beforeEach(async () => {
  dewi = await f.user('dewi', ['DEPT_USER'], ['PRT']);
  spv = await f.user('supri', ['DEPT_SUPERVISOR'], ['PRT']);
  dira = await f.user('dira', ['DIRECTOR'], ['PRT']);
  proc = await f.user('proc', ['PROCUREMENT'], ['PRT', 'LEM']);
  await f.join(dewi, 'PRT');
  await f.join(spv, 'PRT');
});

const PATH = 'purchase-requisitions';
const body = (changes: object = {}) => ({
  departmentId: dept.PRT,
  warehouseId: other['WH-PRT'],
  needDate: '2027-01-15',
  purpose: 'Stok tinta',
  lines: [{ itemId: item.TINTA, qty: '10', estPrice: '50000', notes: null }],
  ...changes,
});
const line = (qty: string, estPrice: string) => [
  { itemId: item.TINTA, qty, estPrice, notes: null },
];
const detail = async (id: string, as = dewi) =>
  (await http(as, 'get', `${PATH}/${id}`).expect(200)).body;
const create = async (changes: object = {}, as = dewi): Promise<string> => {
  const response = await http(as, 'post', PATH, body(changes));
  expect(response.body).toMatchObject({ id: expect.any(String) });
  return response.body.id;
};
const command = async (id: string, name: string, as = dewi) =>
  http(as, 'post', `${PATH}/${id}/${name}`, { version: (await detail(id)).version });
const submitted = async (changes: object = {}) => {
  const id = await create(changes);
  expect((await command(id, 'submit')).status).toBe(204);
  return id;
};
const reject = async (id: string, as: SignedInUser) => {
  const { decidableStepId } = await detail(id, as);
  await http(as, 'post', `approvals/steps/${decidableStepId}/reject`, { reason: 'Mahal' }).expect(
    204,
  );
};
const commitment = (id: string) =>
  f.number(
    `select string_agg(status || ' ' || open_amount::float8, ', ') as n
       from procurement.commitment where source_id = $1`,
    [id],
  );

describe('Purchase Requisition', () => {
  it('disetujui supervisor, dan nilainya menjadi commitment sejak diajukan', async () => {
    const id = await create();
    expect(await detail(id)).toMatchObject({
      prNo: expect.stringMatching(/^PR-PRT-\d{4}-0001$/),
      status: 'DRAFT',
      amount: '500000',
      openCommitment: '0',
      commands: ['update', 'submit'],
    });
    expect(await commitment(id)).toBe('');
    await command(id, 'submit');
    expect(await detail(id)).toMatchObject({ openCommitment: '500000.00', commands: ['withdraw'] });
    expect((await f.approve(id, spv)).status).toBe(204);
    expect(await detail(id)).toMatchObject({ status: 'APPROVED', commands: ['close'] });
    expect(await commitment(id)).toBe('OPEN 500000');
  });

  it('lebih dari Rp50 juta juga butuh Direktur, tepat Rp50 juta tidak', async () => {
    const exact = await submitted({ lines: line('1000', '50000') });
    await f.approve(exact, spv);
    expect((await detail(exact)).status).toBe('APPROVED');

    const above = await submitted({ lines: line('1000', '50000.00001') });
    await f.approve(above, spv);
    expect((await detail(above)).status).toBe('SUBMITTED');
    expect((await f.approve(above, dira)).status).toBe(204);
    expect((await detail(above)).status).toBe('APPROVED');
  });

  it('yang ditolak, ditarik, atau ditutup melepas commitment', async () => {
    const rejected = await submitted();
    await reject(rejected, spv);
    expect(await commitment(rejected)).toBe('RELEASED 0');
    await http(dewi, 'put', `${PATH}/${rejected}`, {
      ...body({ lines: line('4', '50000') }),
      version: (await detail(rejected)).version,
    }).expect(204);
    await command(rejected, 'submit');
    expect(await commitment(rejected)).toBe('OPEN 200000');

    const withdrawn = await submitted();
    await command(withdrawn, 'withdraw');
    expect(await commitment(withdrawn)).toBe('');

    const closed = await submitted();
    expect((await command(closed, 'close')).body.code).toBe('WRONG_STATUS');
    await f.approve(closed, spv);
    expect((await command(closed, 'close')).status).toBe(204);
    expect(await commitment(closed)).toBe('RELEASED 0');
  });

  it('isinya terkunci setelah diajukan, dan hanya pembuatnya yang bisa mengubah', async () => {
    const id = await submitted();
    const change = async (as = dewi) =>
      (await http(as, 'put', `${PATH}/${id}`, { ...body(), version: (await detail(id)).version }))
        .body.code;
    expect(await change()).toBe('WRONG_STATUS');
    await command(id, 'withdraw');
    expect(await change(spv)).toBe('NOT_REQUESTER');
    expect((await command(id, 'submit', spv)).body.code).toBe('NOT_REQUESTER');
    expect(await change()).toBeUndefined();
  });

  it('dua pengajuan bersamaan hanya jadi satu', async () => {
    const id = await create();
    const { version } = await detail(id);
    const results = await Promise.all(
      [1, 2].map(() => http(dewi, 'post', `${PATH}/${id}/submit`, { version })),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([204, 409]);
    expect(await commitment(id)).toBe('OPEN 500000');
  });

  it('menolak gudang, departemen, item, dan nilai yang tidak sesuai', async () => {
    const code = async (changes: object, as = dewi) =>
      (await http(as, 'post', PATH, body(changes))).body.code;
    expect(await code({ warehouseId: other['WH-LEM'] })).toBe('BU_FORBIDDEN');
    expect(await code({ departmentId: dept.LEM })).toBe('DEPARTMENT_FORBIDDEN');
    expect(await code({ lines: [...line('1', '1'), ...line('2', '1')] })).toBe('ITEM_DUPLICATE');
    expect(
      await code({ lines: [{ itemId: item.JASA, qty: '1', estPrice: '1', notes: null }] }),
    ).toBe('ITEM_NOT_STOCKABLE');
    expect(await code({ lines: line('1', '0') })).toBe('VALIDATION_FAILED');
    expect(await code({ lines: line('999999999', '999999999') })).toBe('AMOUNT_TOO_LARGE');
  });

  it('BU tidak bisa diganti karena nomornya memuat kode BU', async () => {
    const both = await f.user('lintas', ['DEPT_USER'], ['PRT', 'LEM']);
    await f.join(both, 'PRT');
    await f.join(both, 'LEM');
    const id = await create({}, both);
    const change = await http(both, 'put', `${PATH}/${id}`, {
      ...body({ departmentId: dept.LEM, warehouseId: other['WH-LEM'] }),
      version: 1,
    });
    expect(change.body.code).toBe('WAREHOUSE_UNIT_FIXED');
  });

  it('terlihat departemennya, dan Procurement hanya setelah diajukan di BU-nya', async () => {
    const lem = await f.user('proc-eng', ['PROCUREMENT'], ['ENG']);
    const id = await create();
    const total = async (as: SignedInUser) => (await http(as, 'get', PATH).expect(200)).body.total;
    expect([await total(spv), await total(proc)]).toEqual([1, 0]);
    await command(id, 'submit');
    expect([await total(proc), await total(lem), await total(users.fina)]).toEqual([1, 0, 1]);
    await http(lem, 'get', `${PATH}/${id}`).expect(404);

    await f.approve(id, spv);
    expect((await detail(id, proc)).commands).toEqual(['close']);
    expect((await command(id, 'close', lem)).body.code).toBe('BU_FORBIDDEN');
    expect((await command(id, 'close', spv)).body.code).toBe('NOT_REQUESTER');
    expect((await command(id, 'close', proc)).status).toBe(204);
  });
});
