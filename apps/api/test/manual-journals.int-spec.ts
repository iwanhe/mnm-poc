import { beforeEach, describe, expect, it } from 'vitest';
import { DAY, stockFixture, YEAR } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const { http, users } = f;

let fini: SignedInUser;
let direktur: SignedInUser;
let auditor: SignedInUser;
let salary: string;
let bank: string;

const line = (accountId: string, debit: string, credit: string, more: object = {}) => ({
  accountId,
  businessUnitId: f.bu.PRT,
  departmentId: null,
  debit,
  credit,
  ...more,
});
const body = (amount = '1000', more: object = {}) => ({
  businessUnitId: f.bu.PRT,
  journalDate: DAY,
  description: 'Gaji kantor',
  lines: [line(salary, amount, '0'), line(bank, '0', amount)],
  ...more,
});
const send = (content: object, user = users.fina) => http(user, 'post', 'manual-journals', content);
const code = async (content: object) => (await send(content)).body.code;
const draft = async (content: object = body()): Promise<string> => {
  const response = await send(content);
  expect(response.body).toMatchObject({ id: expect.any(String) });
  return response.body.id;
};
const detail = async (id: string, user = users.fina) =>
  (await http(user, 'get', `manual-journals/${id}`).expect(200)).body;
const command = async (id: string, name: string, more: object = {}, user = users.fina) => {
  const { version } = (await http(users.fina, 'get', `manual-journals/${id}`)).body;
  return http(user, 'post', `manual-journals/${id}/${name}`, { version, ...more });
};
const submitted = async (content?: object) => {
  const id = await draft(content);
  expect((await command(id, 'submit')).status).toBe(204);
  return id;
};

beforeEach(async () => {
  const units = ['PRT', 'LEM'];
  fini = await f.user('fini', ['FINANCE'], units);
  direktur = await f.user('dirman', ['DIRECTOR'], units);
  auditor = await f.user('audi', ['AUDITOR'], []);
  salary = await f.insert('finance.account', { code: 'GAJI', name: 'Gaji', type: 'EXPENSE' });
  bank = await f.insert('finance.account', { code: 'BANK', name: 'Bank', type: 'ASSET' });
});

describe('jurnal manual', () => {
  it('dibukukan setelah disetujui Finance lain, dan pembatalannya membalik jurnalnya', async () => {
    const id = await submitted();
    expect(await detail(id)).toMatchObject({
      status: 'SUBMITTED',
      total: '1000.00',
      journal: null,
      commands: ['withdraw'],
    });
    expect((await detail(id, fini)).commands).toEqual([]);
    expect(await f.balanceOf('GAJI')).toBe('0');
    expect((await f.approve(id, users.fina)).status).not.toBe(204);
    expect((await f.approve(id, fini)).status).toBe(204);
    expect(await f.balanceOf('GAJI')).toBe('1000');
    expect(await f.balanceOf('BANK')).toBe('-1000');
    const posted = await detail(id);
    expect(posted).toMatchObject({ status: 'POSTED', commands: ['cancel'] });
    const journal = await http(auditor, 'get', `journals/${posted.journal.id}`).expect(200);
    expect(journal.body).toMatchObject({ journalDate: DAY, description: 'Gaji kantor' });

    expect((await command(id, 'cancel', { reason: 'Salah' })).status).toBe(204);
    expect(await f.balanceOf('GAJI')).toBe('0');
    expect(await detail(id)).toMatchObject({ status: 'CANCELLED', commands: [] });
    expect((await command(id, 'cancel', { reason: 'Lagi' })).body.code).toBe('WRONG_STATUS');
  });

  it('di atas Rp50 juta juga butuh Direktur', async () => {
    const small = await submitted(body('50000000'));
    expect((await f.approve(small, fini)).status).toBe(204);
    expect((await detail(small)).status).toBe('POSTED');
    const large = await submitted(body('50000000.01'));
    expect((await f.approve(large, fini)).status).toBe(204);
    expect((await detail(large)).status).toBe('SUBMITTED');
    expect((await f.approve(large, direktur)).status).toBe(204);
    expect((await detail(large)).status).toBe('POSTED');
  });

  it('menolak akun yang dikendalikan modul lain, juga saat disetujui', async () => {
    const inventory = f.account.PERSEDIAAN!;
    const lines = [line(salary, '1', '0'), line(inventory, '0', '1')];
    expect(await code(body('1', { lines }))).toBe('ACCOUNT_CONTROLLED');
    const { body: accounts } = await http(users.fina, 'get', 'manual-journals/accounts');
    const ids = accounts.map((row: { id: string }) => row.id);
    expect(ids).toContain(bank);
    expect(ids).not.toContain(inventory);

    const [waiting, unsent] = [await submitted(), await draft()];
    await f.insert('finance.posting_rule', {
      purpose: 'PAYABLE',
      account_id: bank,
      business_unit_id: f.bu.LEM,
      active: false,
    });
    expect((await f.approve(waiting, fini)).body.code).toBe('ACCOUNT_CONTROLLED');
    expect((await command(unsent, 'submit')).body.code).toBe('ACCOUNT_CONTROLLED');
    await f.query(
      `delete from finance.posting_rule where purpose = 'PAYABLE' and account_id = $1`,
      [bank],
    );
    await f.query(`update finance.account set active = false where id = $1`, [bank]);
    expect((await f.approve(waiting, fini)).body.code).toBe('ACCOUNT_UNKNOWN');
    expect(await f.balanceOf('GAJI')).toBe('0');
  });

  it('isinya diperiksa', async () => {
    const pair = (debit: string, credit: string) => ({
      lines: [line(salary, debit, '0'), line(bank, '0', credit)],
    });
    expect((await send(body('1', pair('100', '99.99')))).body).toMatchObject({
      code: 'UNBALANCED',
      message: expect.stringContaining('0,01'),
    });
    const both = { lines: [line(salary, '5', '5'), line(bank, '5', '5')] };
    expect(await code(body('1', both))).toBe('LINE_SIDE');
    expect(await code(body('0'))).toBe('LINE_SIDE');
    expect(await code(body('1', { journalDate: '2099-01-01' }))).toBe('DATE_IN_FUTURE');
    expect((await send(body('1', { lines: [line(salary, '1', '0')] }))).status).toBe(400);
    expect((await send(body('-1'))).status).toBe(400);
    expect((await send(body('1', { businessUnitId: f.bu.ENG }), fini)).status).toBe(403);
    const other = [line(salary, '1', '0', { businessUnitId: f.bu.ENG }), line(bank, '0', '1')];
    expect((await send(body('1', { lines: other }), fini)).status).toBe(403);
  });

  it('periode yang belum dibuka ditolak saat dibukukan', async () => {
    const id = await submitted(body('1', { journalDate: `${Number(YEAR) - 5}-01-01` }));
    expect((await f.approve(id, fini)).body.code).toBe('PERIOD_MISSING');
    expect((await detail(id)).status).toBe('SUBMITTED');
  });

  it('draft dan yang ditolak bisa diubah, yang diajukan tidak', async () => {
    const id = await draft();
    const save = async (content: object) => {
      const { version } = await detail(id);
      return http(users.fina, 'put', `manual-journals/${id}`, { ...content, version });
    };
    expect((await save(body('250'))).status).toBe(204);
    expect(await detail(id)).toMatchObject({ total: '250.00', lines: [{ debit: '250.00' }, {}] });
    await command(id, 'submit');
    expect((await save(body('1'))).body.code).toBe('WRONG_STATUS');
    expect((await command(id, 'cancel', { reason: 'x' })).body.code).toBe('WRONG_STATUS');
    expect((await command(id, 'withdraw')).status).toBe(204);
    expect((await detail(id)).commands).toEqual(['update', 'submit', 'cancel']);
    await command(id, 'submit');
    const { decidableStepId } = await detail(id, fini);
    const reject = `approvals/steps/${decidableStepId}/reject`;
    expect((await http(fini, 'post', reject, { reason: 'Akunnya salah' })).status).toBe(204);
    expect((await detail(id)).status).toBe('REJECTED');
    expect((await save(body('300'))).status).toBe(204);
    expect((await command(id, 'cancel', { reason: 'x' })).status).toBe(204);
    expect(await f.balanceOf('GAJI')).toBe('0');
  });

  it('hanya terlihat di BU sendiri, dan auditor hanya membaca', async () => {
    const id = await draft(
      body('1', {
        businessUnitId: f.bu.ENG,
        lines: [
          line(salary, '1', '0', { businessUnitId: f.bu.ENG }),
          line(bank, '0', '1', { businessUnitId: f.bu.ENG }),
        ],
      }),
    );
    expect((await http(fini, 'get', `manual-journals/${id}`)).status).toBe(404);
    expect((await http(fini, 'get', 'manual-journals')).body.total).toBe(0);
    expect((await command(id, 'submit', {}, fini)).status).toBe(403);
    expect((await detail(id, auditor)).commands).toEqual([]);
    const search = async (query: string) =>
      (await http(auditor, 'get', `manual-journals?${query}`)).body.total;
    expect([await search('search=GAJI'), await search('search=zzz')]).toEqual([1, 0]);
    expect([await search('status=DRAFT'), await search('status=POSTED')]).toEqual([1, 0]);
  });
});
