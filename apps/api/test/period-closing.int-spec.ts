import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { JournalService } from '../src/modules/finance/journal.service.js';
import { DAY, stockFixture, YEAR } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const { http, users, balanceOf } = f;

let direktur: SignedInUser;
const LAST = `${YEAR}-12-31`;

const periodOf = (month: string) =>
  f.number(`select id::text as n from finance.fiscal_period where month = $1`, [`${month}-01`]);
const act = async (name: string, month: string, body: object = {}, user = users.fina) =>
  http(user, 'post', `fiscal-periods/${await periodOf(month)}/${name}`, body);
const view = async (month: string, user = users.fina) =>
  (await http(user, 'get', `fiscal-periods/${await periodOf(month)}/closing`).expect(200)).body;
const problems = async (month: string, user = users.fina) =>
  (await view(month, user)).checks.flatMap(
    ({ name, problem }: { name: string; problem: string | null }) =>
      problem ? [`${name}: ${problem}`] : [],
  );
/** Semua bulan sebelum ini dianggap sudah ditutup. */
const closedBefore = (month: string) =>
  f.query(`update finance.fiscal_period set status = 'CLOSED' where month < $1`, [`${month}-01`]);
const post = (debit: string, credit: string, amount: string, unit = 'PRT', journalDate = DAY) =>
  f.db().run(users.fina, (tx) =>
    f.service(JournalService).post(tx, users.fina, {
      journalDate,
      businessUnitId: f.bu[unit]!,
      description: 'Uji',
      source: { type: 'UJI', id: randomUUID() },
      lines: [
        { accountId: f.account[debit]!, businessUnitId: f.bu[unit]!, debit: amount, credit: '0' },
        { accountId: f.account[credit]!, businessUnitId: f.bu[unit]!, debit: '0', credit: amount },
      ],
    }),
  );
const decide = async (month: string, decision: string, user = direktur) => {
  const { decidableStepId } = await view(month, user);
  return http(user, 'post', `approvals/steps/${decidableStepId}/${decision}`, {
    ...(decision === 'reject' && { reason: 'Uji' }),
  });
};
const unit = async (code: string, account: string) =>
  f.number(
    `select coalesce(sum(debit - credit), 0)::float8::text as n from finance.journal_line
      where business_unit_id = $1 and account_id = $2`,
    [f.bu[code], f.account[account]],
  );

beforeEach(async () => {
  direktur = await f.user('dirman', ['DIRECTOR'], ['PRT']);
});

describe('checklist', () => {
  it('ditutup setelah semua buku pembantu cocok, berurutan', async () => {
    f.allowMismatch();
    await f.receive('TINTA', '10', '1000');
    expect((await act('close', `${YEAR}-03`)).body.code).toBe('PERIOD_NOT_CLOSABLE');
    await closedBefore(`${YEAR}-03`);
    expect(await view(`${YEAR}-03`)).toMatchObject({ commands: ['close'], hiddenProblems: 0 });
    expect((await view(`${YEAR}-03`, direktur)).commands).toEqual([]);
    expect(await problems(`${YEAR}-03`)).toEqual([]);
    expect((await view(`${YEAR}-03`)).checks).toContainEqual({
      name: 'Penerimaan pembelian',
      businessUnit: expect.objectContaining({ code: 'PRT' }),
      subledger: '-10000.00',
      ledger: '-10000.00',
      problem: null,
    });

    await post('UTANG', 'AWAL', '250');
    expect(await problems(`${YEAR}-03`)).toEqual(['Utang usaha: Berbeda Rp250']);
    expect((await view(`${YEAR}-03`)).commands).toEqual([]);
    expect((await act('close', `${YEAR}-03`)).body).toMatchObject({
      code: 'PERIOD_NOT_READY',
      message: expect.stringContaining('1 hal'),
    });
    await post('AWAL', 'UTANG', '250');
    expect((await act('close', `${YEAR}-03`)).status).toBe(204);
    expect(await view(`${YEAR}-03`)).toMatchObject({
      status: 'CLOSED',
      checks: [],
      commands: ['reopen'],
    });
  });

  it('nilai persediaan yang berbeda dari buku besar ketahuan', async () => {
    f.allowMismatch();
    await f.receive('TINTA', '10', '1000');
    await post('PERSEDIAAN', 'AWAL', '5');
    expect(await problems(`${YEAR}-03`)).toEqual(['Persediaan: Berbeda Rp5']);
    await post('AWAL', 'PERSEDIAAN', '5');
    await f.query('update inventory.stock_balance set qty_on_hand = 9');
    expect(await problems(`${YEAR}-03`)).toEqual([
      'Persediaan: Qty 1 saldo stok berbeda dari kartunya',
    ]);
  });

  it('kegunaan yang berbagi akun dicocokkan bersama', async () => {
    await f.receive('TINTA', '10', '1000');
    await f.query(
      `update finance.posting_rule set account_id = $1 where purpose in ('PAYABLE', 'WIP')`,
      [f.account.GRIR],
    );
    const { checks } = await view(`${YEAR}-03`);
    expect(checks).toContainEqual(
      expect.objectContaining({
        name: 'Penerimaan pembelian dan barang dalam proses dan utang usaha',
        ledger: '-10000.00',
        problem: null,
      }),
    );
    expect(await problems(`${YEAR}-03`)).toEqual([]);
  });

  it('menunggu proses akhir bulan dan dokumen yang belum diputuskan', async () => {
    const wages = await f.insert('finance.account', {
      code: 'GAJI',
      name: 'Gaji',
      type: 'EXPENSE',
      cost_pool: 'LABOUR',
    });
    f.account.GAJI = wages;
    await f.user('fini', ['FINANCE'], ['PRT']);
    const other = await f.insert('finance.account', { code: 'KAS', name: 'Kas', type: 'ASSET' });
    const line = { businessUnitId: f.bu.PRT, departmentId: null };
    const { body } = await http(users.fina, 'post', 'manual-journals', {
      businessUnitId: f.bu.PRT,
      journalDate: `${YEAR}-03-31`,
      description: 'Menunggu',
      lines: [
        { ...line, accountId: wages, debit: '1', credit: '0' },
        { ...line, accountId: other, debit: '0', credit: '1' },
      ],
    });
    expect(await problems(`${YEAR}-03`)).toEqual([]);
    const submit = `manual-journals/${body.id}/submit`;
    await http(users.fina, 'post', submit, { version: 1 }).expect(204);
    await post('GAJI', 'AWAL', '500');
    expect(await problems(`${YEAR}-03`)).toEqual([
      'Proses akhir bulan: Masih ada biaya yang belum dibagi ke Job dan proyek',
      `Dokumen menunggu approval: Putuskan atau tarik dulu ${body.docNo}`,
    ]);
    // Yang bertanggal bulan berikutnya tidak menahan.
    expect(await problems(`${YEAR}-02`)).toEqual([]);
    await act('month-end', `${YEAR}-03`, { businessUnitId: f.bu.PRT });
    await http(users.fina, 'post', `manual-journals/${body.id}/withdraw`, {}).expect(204);
    expect(await problems(`${YEAR}-03`)).toEqual([]);
  });

  it('mutasi bank harus sudah diimpor dan dicocokkan, kecuali untuk kas', async () => {
    const bank = async (code: string, bankName: string | null) => {
      f.account[code] = await f.insert('finance.account', { code, name: code, type: 'ASSET' });
      return f.insert('finance.bank_account', {
        code,
        name: code,
        bank_name: bankName,
        account_no: bankName && '1',
        account_id: f.account[code],
      });
    };
    const bca = await bank('BCA', 'BCA');
    await bank('KASKECIL', null);
    await post('BCA', 'AWAL', '100');
    await post('KASKECIL', 'AWAL', '100');
    expect(await problems(`${YEAR}-03`)).toEqual([
      'Rekening BCA: Mutasi bank bulan ini belum diimpor',
    ]);
    expect(await problems(`${YEAR}-04`)).toEqual([]);
    const file = await f.insert('finance.bank_statement_import', {
      bank_account_id: bca,
      file_name: 'a.csv',
      imported_rows: 1,
      skipped_rows: 0,
      created_by: users.fina.userId,
    });
    const statement = await f.insert('finance.bank_statement_line', {
      bank_account_id: bca,
      bank_statement_import_id: file,
      line_no: 1,
      txn_date: `${YEAR}-03-31`,
      description: 'Setoran',
      amount: '100',
      row_key: 'x',
    });
    expect(await problems(`${YEAR}-03`)).toEqual(['Rekening BCA: 1 mutasi bank belum dicocokkan']);
    expect(await problems(`${YEAR}-04`)).toEqual(['Rekening BCA: 1 mutasi bank belum dicocokkan']);
    expect(await problems(`${YEAR}-02`)).toEqual([]);
    const match = await f.insert('finance.bank_match', {
      bank_account_id: bca,
      created_by: users.fina.userId,
    });
    await f.insert('finance.bank_match_item', {
      bank_match_id: match,
      bank_statement_line_id: statement,
    });
    expect(await problems(`${YEAR}-03`)).toEqual([]);
  });

  it('BU lain hanya terlihat sebagai jumlah masalah, tetapi tetap menahan', async () => {
    f.allowMismatch();
    await closedBefore(`${YEAR}-03`);
    await post('UTANG', 'AWAL', '9', 'LEM');
    const printing = await f.user('finprt', ['FINANCE'], ['PRT']);
    const seen = await view(`${YEAR}-03`, printing);
    expect(seen).toMatchObject({ hiddenProblems: 1, commands: [] });
    expect(JSON.stringify(seen.checks)).not.toContain('LEM');
    expect((await act('close', `${YEAR}-03`, {}, printing)).body.code).toBe('PERIOD_NOT_READY');
    expect(await view(`${YEAR}-03`, direktur)).toMatchObject({ hiddenProblems: 0, commands: [] });
    expect((await act('close', `${YEAR}-03`, {}, direktur)).status).toBe(403);
  });
});

describe('membuka kembali', () => {
  const MARCH = `${YEAR}-03`;
  const reopen = (month = MARCH) => act('reopen', month, { reason: 'Tagihan susulan' });

  beforeEach(async () => {
    await closedBefore(MARCH);
    expect((await act('close', MARCH)).status).toBe(204);
  });

  it('hanya setelah disetujui Direktur', async () => {
    expect((await reopen()).status).toBe(204);
    expect((await reopen()).body.code).toBe('ALREADY_SUBMITTED');
    expect(await view(MARCH)).toMatchObject({
      status: 'CLOSED',
      reopenReason: 'Tagihan susulan',
      commands: ['withdraw'],
    });
    await expect(post('BEBAN', 'AWAL', '1')).rejects.toMatchObject({
      response: { code: 'PERIOD_CLOSED' },
    });
    expect((await decide(MARCH, 'reject')).status).toBe(204);
    expect(await view(MARCH)).toMatchObject({ status: 'CLOSED', commands: ['reopen'] });
    await reopen();
    expect((await act('withdraw-reopen', MARCH)).status).toBe(204);
    await reopen();
    expect((await decide(MARCH, 'approve')).status).toBe(204);
    expect(await view(MARCH)).toMatchObject({ status: 'OPEN', reopenReason: null });
    await expect(post('BEBAN', 'AWAL', '1')).resolves.toBeDefined();
    const { rows } = await f.query(
      `select details->>'reason' as reason from audit.event where action = 'fiscal_period.reopened'`,
    );
    expect(rows).toEqual([{ reason: 'Tagihan susulan' }]);
  });

  it('tidak jadi bila bulan berikutnya sudah ditutup', async () => {
    await reopen();
    expect((await act('close', `${YEAR}-04`)).status).toBe(204);
    expect((await decide(MARCH, 'approve')).body.code).toBe('PERIOD_NOT_REOPENABLE');
    expect((await view(MARCH)).status).toBe('CLOSED');
    await act('withdraw-reopen', MARCH);
    expect((await reopen()).body.code).toBe('PERIOD_NOT_REOPENABLE');
  });
});

describe('tutup tahun', () => {
  const DECEMBER = `${YEAR}-12`;

  it('memindahkan laba rugi setiap BU ke saldo laba, dan dibalik bila dibuka lagi', async () => {
    await post('AWAL', 'PENDAPATAN', '1000');
    await post('BEBAN', 'AWAL', '300', 'PRT', LAST);
    await post('BEBAN', 'AWAL', '40', 'LEM');
    // Tahun berikutnya tidak ikut.
    await post('BEBAN', 'AWAL', '7', 'PRT', `${YEAR + 1}-01-01`);
    await closedBefore(`${YEAR}-11`);
    expect((await act('close', `${YEAR}-11`)).status).toBe(204);
    expect(await balanceOf('LABA')).toBe('0');
    expect((await act('close', DECEMBER)).status).toBe(204);
    expect(await Promise.all(['PRT', 'LEM', 'ENG'].map((code) => unit(code, 'LABA')))).toEqual([
      '-700',
      '40',
      '0',
    ]);
    expect(await unit('PRT', 'PENDAPATAN')).toBe('0');
    expect(await balanceOf('BEBAN')).toBe('7');
    const { rows } = await f.query(
      `select distinct journal_date::text as day from finance.ledger_line where year_closing`,
    );
    expect(rows).toEqual([{ day: LAST }]);

    await act('reopen', DECEMBER, { reason: 'Koreksi audit' });
    expect((await decide(DECEMBER, 'approve')).status).toBe(204);
    expect(await balanceOf('LABA')).toBe('0');
    expect(await balanceOf('BEBAN')).toBe('347');
    await post('BEBAN', 'AWAL', '100', 'PRT', LAST);
    expect((await act('close', DECEMBER)).status).toBe(204);
    expect(await unit('PRT', 'LABA')).toBe('-600');
    await act('reopen', DECEMBER, { reason: 'Koreksi lagi' });
    expect((await decide(DECEMBER, 'approve')).status).toBe(204);
    expect(await balanceOf('LABA')).toBe('0');
    expect((await act('close', DECEMBER)).status).toBe(204);
    expect(await unit('PRT', 'LABA')).toBe('-600');
    expect(await problems(`${YEAR + 1}-01`)).toEqual([]);
  });

  it('biaya proyek dan yang dibagi tetap cocok setelah tahunnya ditutup', async () => {
    f.account.GAJI = await f.insert('finance.account', {
      code: 'GAJI',
      name: 'Gaji',
      type: 'EXPENSE',
      cost_pool: 'LABOUR',
    });
    await post('GAJI', 'AWAL', '500', 'PRT', LAST);
    await act('month-end', DECEMBER, { businessUnitId: f.bu.PRT });
    await closedBefore(DECEMBER);
    expect((await act('close', DECEMBER)).status).toBe(204);
    expect(await balanceOf('GAJI')).toBe('0');
    const id = await periodOf(DECEMBER);
    const { units } = (await http(users.fina, 'get', `fiscal-periods/${id}/month-end`)).body;
    const printing = units.find(
      (row: { businessUnit: { code: string } }) => row.businessUnit.code === 'PRT',
    );
    expect(printing.costs[1]).toMatchObject({ actual: '500.00', remaining: '0.00' });
  });
});

describe('akun aturan posting', () => {
  it('tidak bisa dipindah selama buku pembantunya masih bersaldo', async () => {
    await f.receive('TINTA', '10', '1000');
    const [rule] = (await http(users.fina, 'get', 'posting-rules?purpose=RECEIPT')).body.items;
    const move = (accountId: string, version = 1) =>
      http(users.fina, 'put', `posting-rules/${rule.id}`, { version, accountId });
    expect((await move(f.account.UTANG!)).body.code).toBe('ACCOUNT_HAS_BALANCE');
    expect((await move(f.account.GRIR!)).status).toBe(204);
    const [other] = (await http(users.fina, 'get', 'posting-rules?purpose=MISC_IN')).body.items;
    await post('BEBAN', 'AWAL', '1');
    const change = { version: 1, accountId: f.account.BEBAN };
    expect((await http(users.fina, 'put', `posting-rules/${other.id}`, change)).status).toBe(204);
  });
});
