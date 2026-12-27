import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { JournalService } from '../src/modules/finance/journal.service.js';
import { stockFixture, YEAR } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const { http, users } = f;

let auditor: SignedInUser;

type Side = [account: string, amount: string, unit?: string];
const post = (journalDate: string, debit: Side, credit: Side) =>
  f.db().run(users.fina, (tx) =>
    f.service(JournalService).post(tx, users.fina, {
      journalDate,
      businessUnitId: f.bu[debit[2] ?? 'PRT']!,
      description: 'Uji',
      source: { type: 'UJI', id: randomUUID() },
      lines: [debit, credit].map(([code, amount, unit = 'PRT'], index) => ({
        accountId: f.account[code]!,
        businessUnitId: f.bu[unit]!,
        debit: index === 0 ? amount : '0',
        credit: index === 0 ? '0' : amount,
      })),
    }),
  );
const statement = async (key: string, query = '', user = auditor) =>
  (await http(user, 'get', `financial-statements/${key}?to=${YEAR}-12-31&${query}`).expect(200))
    .body;
/** `Judul`, atau `label: angka per kolom` tanpa kode akun. */
const lines = async (key: string, query?: string, user?: SignedInUser): Promise<string[]> =>
  (await statement(key, query, user)).rows.map(
    ({ label, amounts }: { label: string; amounts: string[] }) =>
      amounts.length === 0 ? label : `${label.split(' ')[0]}: ${amounts.map(Number).join(' ')}`,
  );
const totals = async (key: string, query?: string, user?: SignedInUser) =>
  Object.fromEntries(
    (await statement(key, query, user)).rows
      .filter(
        ({ kind, accountId }: { kind: string; accountId: string }) =>
          kind !== 'SECTION' && !accountId,
      )
      .map(({ label, amounts }: { label: string; amounts: string[] }) => [
        label,
        amounts.map(Number),
      ]),
  );

/** Tahun lalu sebelum Maret: modal 1.000. Setelahnya: penjualan, biaya, mesin, dan pinjaman. */
beforeEach(async () => {
  f.allowMismatch();
  auditor = await f.user('audi', ['AUDITOR'], []);
  for (const [code, type] of [
    ['BANK', 'ASSET'],
    ['MESIN', 'ASSET'],
    ['PINJAMAN', 'LIABILITY'],
  ] as const) {
    f.account[code] = await f.insert('finance.account', { code, name: code, type });
  }
  await f.insert('finance.bank_account', { code: 'B', name: 'B', account_id: f.account.BANK });
  await f.query(`update finance.account set cash_flow = 'INVESTING' where code = 'MESIN'`);
  await f.query(`update finance.account set cash_flow = 'FINANCING' where code = 'PINJAMAN'`);
  await post(`${YEAR}-01-05`, ['BANK', '1000'], ['AWAL', '1000']);
  await post(`${YEAR}-03-01`, ['PIUTANG', '500'], ['PENDAPATAN', '500']);
  await post(`${YEAR}-03-02`, ['BANK', '200'], ['PIUTANG', '200']);
  await post(`${YEAR}-03-03`, ['HPP', '150'], ['PERSEDIAAN', '150']);
  await post(`${YEAR}-03-04`, ['BEBAN', '40', 'LEM'], ['BANK', '40', 'LEM']);
  await post(`${YEAR}-03-05`, ['MESIN', '300'], ['BANK', '300']);
  await post(`${YEAR}-03-06`, ['BANK', '100', 'LEM'], ['PINJAMAN', '100', 'LEM']);
});
const MARCH = `from=${YEAR}-03-01`;

describe('neraca saldo', () => {
  it('membuka dengan saldo sebelumnya, dan kedua sisinya sama', async () => {
    const { columns, rows, from } = await statement('neraca-saldo', MARCH);
    expect(columns).toEqual(['Saldo awal', 'Debit', 'Kredit', 'Saldo akhir']);
    expect(from).toBe(`${YEAR}-03-01`);
    const row = (code: string) =>
      rows.find(({ label }: { label: string }) => label.startsWith(`${code} `));
    expect(row('BANK')).toMatchObject({
      accountId: f.account.BANK,
      amounts: ['1000.00', '300.00', '340.00', '960.00'],
    });
    expect(row('AWAL').amounts).toEqual(['-1000.00', '0.00', '0.00', '-1000.00']);
    expect(rows.at(-1)).toMatchObject({
      kind: 'TOTAL',
      amounts: ['0.00', '1290.00', '1290.00', '0.00'],
    });
    expect(row('WIP')).toBeUndefined();
  });
});

describe('laba rugi', () => {
  it('per BU, dengan beban pokok terpisah dari beban lain', async () => {
    expect((await statement('laba-rugi')).columns).toEqual(['ENG', 'LEM', 'PRT', 'Jumlah']);
    expect(await lines('laba-rugi')).toEqual([
      'Pendapatan',
      'PENDAPATAN: 0 0 500 500',
      'Jumlah: 0 0 500 500',
      'Beban pokok',
      'HPP: 0 0 150 150',
      'Jumlah: 0 0 150 150',
      'Laba: 0 0 350 350',
      'Beban lain',
      'BEBAN: 0 40 0 40',
      'Jumlah: 0 40 0 40',
      'Laba: 0 -40 350 310',
    ]);
    expect((await totals('laba-rugi', `from=${YEAR}-03-03`))['Laba bersih']).toEqual([
      0, -40, -150, -190,
    ]);
    // Transaksi setelah tanggal akhir tidak ikut.
    const early = await http(auditor, 'get', `financial-statements/laba-rugi?to=${YEAR}-03-02`);
    expect(early.body.rows.at(-1).amounts).toEqual(['0.00', '0.00', '500.00', '500.00']);
  });

  it('hanya BU yang boleh dibaca atau dipilih', async () => {
    const printing = await f.user('finprt', ['FINANCE'], ['PRT']);
    expect((await statement('laba-rugi', '', printing)).columns).toEqual(['PRT']);
    expect((await totals('laba-rugi', '', printing))['Laba bersih']).toEqual([350]);
    expect((await totals('laba-rugi', `businessUnitId=${f.bu.LEM}`))['Laba bersih']).toEqual([-40]);
    const { columns, rows } = await statement('laba-rugi', `businessUnitId=${f.bu.LEM}`, printing);
    expect(columns).toEqual([]);
    expect(rows.every(({ amounts }: { amounts: string[] }) => amounts.length === 0)).toBe(true);
    expect((await http(users.gudang, 'get', 'financial-statements/neraca')).status).toBe(403);
  });
});

describe('neraca', () => {
  it('aset sama dengan kewajiban dan ekuitas, termasuk laba yang belum ditutup', async () => {
    expect(await totals('neraca')).toEqual({
      'Jumlah aset': [0, 60, 1350, 1410],
      'Jumlah kewajiban': [0, 100, 0, 100],
      'Laba rugi yang belum ditutup': [0, -40, 350, 310],
      'Jumlah ekuitas': [0, -40, 1350, 1310],
      'Jumlah kewajiban dan ekuitas': [0, 60, 1350, 1410],
    });
    expect((await statement('neraca')).from).toBeNull();
  });

  it('jurnal antar BU terlihat sebagai saldo antar BU, dan nol di jumlahnya', async () => {
    await post(`${YEAR}-04-01`, ['BANK', '70', 'LEM'], ['BANK', '70', 'PRT']);
    expect(await totals('neraca')).toMatchObject({
      'Jumlah aset': [0, 130, 1280, 1410],
      'Saldo antar BU': [0, 70, -70, 0],
      'Jumlah kewajiban dan ekuitas': [0, 130, 1280, 1410],
    });
    expect(await totals('arus-kas')).toMatchObject({
      'Saldo antar BU': [0, 70, -70, 0],
      'Kas akhir': [0, 130, 830, 960],
    });
  });

  it('tahun yang ditutup pindah ke saldo laba, dan laba ruginya tetap terbaca', async () => {
    const before = await totals('laba-rugi');
    await f.query(
      `update finance.posting_rule set active = false
        where purpose not in ('RETAINED_EARNINGS', 'COGS', 'INVENTORY')`,
    );
    await f.query(
      `delete from finance.posting_rule where purpose not in ('RETAINED_EARNINGS', 'COGS')`,
    );
    await f.query(`update finance.fiscal_period set status = 'CLOSED' where month < $1`, [
      `${YEAR}-12-01`,
    ]);
    const id = await f.number(`select id::text as n from finance.fiscal_period where month = $1`, [
      `${YEAR}-12-01`,
    ]);
    expect((await http(users.fina, 'post', `fiscal-periods/${id}/close`, {})).status).toBe(204);
    expect(await totals('laba-rugi')).toEqual(before);
    expect(await totals('neraca')).toMatchObject({
      'Laba rugi yang belum ditutup': [0, 0, 0, 0],
      'Jumlah kewajiban dan ekuitas': [0, 60, 1350, 1410],
    });
    expect(await lines('neraca')).toContain('LABA: 0 -40 350 310');
    expect(await totals('arus-kas')).toMatchObject({
      'Laba bersih': [0, -40, 350, 310],
      'Kenaikan (penurunan) kas': [0, 60, 900, 960],
    });
  });
});

describe('arus kas', () => {
  it('dari laba bersih ke kenaikan kas, menurut kelompok akunnya', async () => {
    expect(await lines('arus-kas', MARCH)).toEqual([
      'Arus kas operasi',
      'Laba: 0 -40 350 310',
      'PERSEDIAAN: 0 0 150 150',
      'PIUTANG: 0 0 -300 -300',
      'Jumlah: 0 -40 200 160',
      'Arus kas investasi',
      'MESIN: 0 0 -300 -300',
      'Jumlah: 0 0 -300 -300',
      'Arus kas pendanaan',
      'PINJAMAN: 0 100 0 100',
      'Jumlah: 0 100 0 100',
      'Kenaikan: 0 60 -100 -40',
      'Kas: 0 0 1000 1000',
      'Kas: 0 60 900 960',
    ]);
    // Ekuitas tanpa kelompok adalah pendanaan.
    expect(await totals('arus-kas')).toMatchObject({
      'Jumlah arus kas pendanaan': [0, 100, 1000, 1100],
    });
  });
});

describe('buku besar', () => {
  const ledger = async (code: string, query = '', user = auditor) =>
    (await http(user, 'get', `general-ledger?accountId=${f.account[code]}&${query}`)).body;

  it('saldo berjalan tetap benar di halaman mana pun, sampai ke jurnalnya', async () => {
    const all = await ledger('BANK', MARCH);
    expect(all).toMatchObject({ opening: '1000.00', closing: '960.00', total: 4 });
    expect(all.items.map(({ balance }: { balance: string }) => Number(balance))).toEqual([
      1200, 1160, 860, 960,
    ]);
    const second = await ledger('BANK', `${MARCH}&page=2&pageSize=3`);
    expect(second.items).toEqual([all.items[3]]);
    await http(auditor, 'get', `journals/${second.items[0].journalId}`).expect(200);
    const printing = await f.user('finprt', ['FINANCE'], ['PRT']);
    expect(await ledger('BANK', '', printing)).toMatchObject({ closing: '900.00', total: 3 });
    expect(await ledger('BANK', `businessUnitId=${f.bu.LEM}`)).toMatchObject({ closing: '60.00' });
    expect((await ledger('BANK', `to=${YEAR}-03-02`)).closing).toBe('1200.00');
    expect((await http(auditor, 'get', `general-ledger?accountId=${randomUUID()}`)).status).toBe(
      404,
    );
  });

  it('jurnal menyebut dokumen asalnya', async () => {
    const { body } = await http(users.fina, 'post', 'manual-journals', {
      businessUnitId: f.bu.PRT,
      journalDate: `${YEAR}-03-07`,
      description: 'Bunga',
      lines: [
        {
          accountId: f.account.BANK,
          businessUnitId: f.bu.PRT,
          departmentId: null,
          debit: '5',
          credit: '0',
        },
        {
          accountId: f.account.PINJAMAN,
          businessUnitId: f.bu.PRT,
          departmentId: null,
          debit: '0',
          credit: '5',
        },
      ],
    });
    const fini = await f.user('fini', ['FINANCE'], ['PRT']);
    await http(users.fina, 'post', `manual-journals/${body.id}/submit`, { version: 1 }).expect(204);
    expect((await f.approve(body.id, fini)).status).toBe(204);
    const { items } = await ledger('BANK', `from=${YEAR}-03-07`);
    const journal = (await http(auditor, 'get', `journals/${items[0].journalId}`)).body;
    expect(journal.source).toEqual({ page: 'MANUAL_JOURNAL', id: body.id, docNo: body.docNo });
  });
});

describe('isian', () => {
  it('ekspor memuat angka yang sama dan tercatat di audit', async () => {
    const response = await http(
      auditor,
      'get',
      `financial-statements/laba-rugi/export?to=${YEAR}-12-31`,
    );
    expect(response.headers['content-disposition']).toContain(`laba-rugi-${YEAR}-12-31.csv`);
    expect(response.text).toContain('Laba bersih;0,00;-40,00;350,00;310,00');
    expect(response.text).toContain(`${YEAR}-01-01 s.d. ${YEAR}-12-31`);
    expect(
      await f.number(
        `select count(*)::text as n from audit.event where action = 'report.exported'`,
      ),
    ).toBe('1');
  });

  it('kunci, tanggal, dan kelompok akun diperiksa', async () => {
    expect((await http(auditor, 'get', 'financial-statements/lain')).status).toBe(400);
    const reversed = await http(
      auditor,
      'get',
      `financial-statements/laba-rugi?from=${YEAR}-02-01&to=${YEAR}-01-01`,
    );
    expect(reversed.body.code).toBe('DATES_INVALID');
    const create = (type: string) =>
      http(users.fina, 'post', 'accounts', { code: 'X', name: 'X', type, cashFlow: 'INVESTING' });
    expect((await create('EXPENSE')).body.code).toBe('CASH_FLOW_TYPE');
    expect((await create('ASSET')).status).toBe(204);
    const [account] = (await http(users.fina, 'get', 'accounts?search=X')).body.items;
    expect(account.cashFlow).toBe('INVESTING');
    const change = (id: string, content: object) =>
      http(users.fina, 'put', `accounts/${id}`, { name: 'X', version: 1, ...content });
    expect((await change(f.account.BEBAN!, { cashFlow: 'OPERATING' })).body.code).toBe(
      'CASH_FLOW_TYPE',
    );
    expect((await change(account.id, { cashFlow: null })).status).toBe(204);
  });
});
