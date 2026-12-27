import { setTimeout as sleep } from 'node:timers/promises';
import { beforeEach, describe, expect, it } from 'vitest';
import { DAY, stockFixture, YEAR } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const { http, users, bu, other } = f;

let bank: string;

const HEADER = 'tanggal;keterangan;referensi;keluar;masuk;saldo\n';
const upload = (text: string, user = users.fina, id = bank) =>
  http(user, 'post', `bank-accounts/${id}/statements`).attach(
    'file',
    Buffer.from(HEADER + text),
    'mutasi.csv',
  );
const get = async (path: string, user = users.fina) =>
  (await http(user, 'get', path).expect(200)).body;
const overview = (user = users.fina) => get(`bank-accounts/${bank}/reconciliation`, user);
const matches = () => get(`bank-accounts/${bank}/matches`);
const auto = (user = users.fina) => http(user, 'post', `bank-accounts/${bank}/matches/auto`, {});
const match = (statementLineIds: string[], journalLineIds: string[], user = users.fina) =>
  http(user, 'post', `bank-accounts/${bank}/matches`, { statementLineIds, journalLineIds });
const receive = async (amount: string, receiptDate = DAY, unit = 'PRT'): Promise<string> => {
  const { body } = await http(users.fina, 'post', 'customer-receipts', {
    customerId: other.customer,
    businessUnitId: bu[unit],
    bankAccountId: bank,
    receiptDate,
    reference: 'TRF',
    amount,
    notes: null,
    allocations: [],
  });
  return body.id;
};
const cancelReceipt = async (id: string) =>
  http(users.fina, 'post', `customer-receipts/${id}/cancel`, {
    version: (await get(`customer-receipts/${id}`)).version,
    reason: 'Batal',
  });
const counts = async () => {
  const { statementLines, entries } = await overview();
  return [statementLines.length, entries.length];
};

beforeEach(async () => {
  const account = await f.insert('finance.account', { code: 'BANK', name: 'Bank', type: 'ASSET' });
  bank = await f.insert('finance.bank_account', { code: 'BCA', name: 'BCA', account_id: account });
});

describe('rekonsiliasi bank', () => {
  it('mutasi yang sama tidak diimpor dua kali, walau berkasnya tumpang tindih', async () => {
    const rows = `${DAY};Transfer A;R1;;1.000;1.000\n${DAY};Biaya;;10;;990\n`;
    await upload(rows).expect(204);
    expect(await overview()).toMatchObject({
      bankAccount: { code: 'BCA' },
      bookBalance: '0.00',
      bankBalance: '990.00',
      bankDate: DAY,
      difference: '0.00',
      lastImport: { fileName: 'mutasi.csv', importedRows: 2, skippedRows: 0 },
      statementLines: [
        { description: 'Transfer A', reference: 'R1', amount: '1000.00' },
        { amount: '-10.00' },
      ],
      canManage: true,
    });
    await upload(`${rows}${YEAR}-03-11;Biaya;;10;;980\n`).expect(204);
    expect(await overview()).toMatchObject({
      bankBalance: '980.00',
      lastImport: { importedRows: 1, skippedRows: 2 },
    });
    expect(await counts()).toEqual([3, 0]);
    // Rekening lain boleh punya mutasi yang sama.
    const account = await f.insert('finance.account', { code: 'KAS', name: 'Kas', type: 'ASSET' });
    const second = await f.insert('finance.bank_account', {
      code: 'KAS',
      name: 'Kas',
      account_id: account,
    });
    await upload(rows, users.fina, second).expect(204);
    expect((await get(`bank-accounts/${second}/reconciliation`)).statementLines).toHaveLength(2);
    expect((await upload(`2099-01-01;x;;1;;`)).body.code).toBe('DATE_IN_FUTURE');
    expect((await upload('')).body.code).toBe('FILE_EMPTY');
    const { body } = await http(users.fina, 'post', `bank-accounts/${bank}/statements`);
    expect(body.code).toBe('FILE_REQUIRED');
  });

  it('mencocokkan sendiri hanya pasangan yang tidak meragukan', async () => {
    await receive('1000');
    await receive('500');
    await receive('500');
    await receive('700', `${YEAR}-03-01`);
    await receive('800', `${YEAR}-03-15`);
    await upload(
      [
        `${YEAR}-03-12;A;;;1000;`,
        `${DAY};B;;;500;`,
        `${DAY};C;;;700;`,
        `${DAY};D;;;800;`,
        `${DAY};E;;1000;;`,
      ].join('\n'),
    ).expect(204);
    await auto().expect(204);
    const { items } = await matches();
    expect(
      items.map(({ automatic, statementLines, entries }: never) => [
        automatic,
        (statementLines as { description: string }[])[0]!.description,
        (entries as { amount: string }[])[0]!.amount,
      ]),
    ).toEqual([
      [true, 'A', '1000.00'],
      [true, 'D', '800.00'],
    ]);
    // 700 terlalu jauh tanggalnya, dan 500 punya dua calon.
    expect(await counts()).toEqual([3, 3]);
    // Dua mutasi untuk satu jurnal juga meragukan.
    await receive('90');
    await upload(`${DAY};F;;;90;\n${DAY};G;;;90;`).expect(204);
    await auto().expect(204);
    expect((await matches()).total).toBe(2);
  });

  it('dicocokkan berkelompok bila jumlahnya sama, lalu jurnalnya terkunci', async () => {
    const id = await receive('600');
    await receive('400', DAY, 'LEM');
    await upload(`${DAY};Setoran;;;1000;1000`).expect(204);
    const { statementLines, entries, difference } = await overview();
    expect(difference).toBe('0.00');
    const line = statementLines[0].id;
    const [one, two] = entries.map((entry: { id: string }) => entry.id);
    expect((await match([line], [one])).body).toMatchObject({
      code: 'AMOUNTS_DIFFER',
      message: 'Jumlahnya berbeda Rp400',
    });
    expect((await match([line], [])).body.code).toBe('SELECTION_REQUIRED');
    await match([line], [one, two]).expect(204);
    expect(await counts()).toEqual([0, 0]);
    expect((await overview()).difference).toBe('0.00');
    expect((await match([line], [one, two])).body.code).toBe('ALREADY_MATCHED');
    expect((await cancelReceipt(id)).body.code).toBe('RECONCILED');

    const { items } = await matches();
    await http(users.fina, 'post', `bank-matches/${items[0].id}/cancel`, {
      reason: 'Salah',
    }).expect(204);
    expect(await counts()).toEqual([1, 2]);
    expect((await matches()).total).toBe(0);
    expect((await cancelReceipt(id)).status).toBe(204);
    // Uangnya tidak jadi bergerak, jadi jurnal dan baliknya saling menghapus.
    await auto().expect(204);
    expect(await counts()).toEqual([1, 1]);
  });

  it('jurnal rekening lain tidak bisa dipakai, dan selisih saldo terlihat', async () => {
    await receive('100');
    const [entry] = (await overview()).entries;
    const account = await f.insert('finance.account', { code: 'KAS', name: 'Kas', type: 'ASSET' });
    const mine = bank;
    bank = await f.insert('finance.bank_account', { code: 'K', name: 'K', account_id: account });
    await upload(`${DAY};x;;;100;100`).expect(204);
    const [line] = (await overview()).statementLines;
    expect((await match([line.id], [entry.id])).body.code).toBe('ALREADY_MATCHED');
    bank = mine;
    expect((await match([line.id], [entry.id])).body.code).toBe('ALREADY_MATCHED');
    // Saldo awal bank 50 belum ada di buku.
    await upload(`${DAY};x;;;100;150`).expect(204);
    expect((await overview()).difference).toBe('-50.00');
  });

  it('dua orang bersamaan tidak mencocokkan baris yang sama', async () => {
    await receive('100');
    await upload(`${DAY};x;;;100;`).expect(204);
    const { statementLines, entries } = await overview();
    await f.query('begin');
    await f.query('select 1 from finance.bank_account for update');
    const sent = [1, 2].map(() =>
      match([statementLines[0].id], [entries[0].id]).then(({ body, status }) =>
        String(body.code ?? status),
      ),
    );
    await sleep(700);
    await f.query('commit');
    expect((await Promise.all(sent)).sort()).toEqual(['204', 'ALREADY_MATCHED']);
  });

  it('hanya Finance yang mengubah, dan keterangan BU lain disembunyikan', async () => {
    await receive('100', DAY, 'LEM');
    const auditor: SignedInUser = await f.user('audi', ['AUDITOR']);
    const printing = await f.user('fprt', ['FINANCE'], ['PRT']);
    expect((await overview(printing)).entries[0].description).toBeNull();
    expect((await overview()).entries[0].description).toMatch(/^Penerimaan RV-LEM/);
    const seen = await overview(auditor);
    expect(seen.entries[0].description).toMatch(/^Penerimaan RV-LEM/);
    expect(seen.canManage).toBe(false);
    await auto(auditor).expect(403);
    await upload('x', auditor).expect(403);
    await http(users.gudang, 'get', `bank-accounts/${bank}/reconciliation`).expect(403);
    await http(users.fina, 'get', `bank-accounts/${bu.PRT}/reconciliation`).expect(404);
  });
});
