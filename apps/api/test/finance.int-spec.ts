import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type JournalInput, JournalService } from '../src/modules/finance/journal.service.js';
import { PostingRules } from '../src/modules/finance/posting-rules.service.js';
import { loadConfig } from '../src/platform/config/app-config.js';
import { DbService, type Tx } from '../src/platform/db/db.service.js';
import { startTestApp } from './support/test-app.ts';
import { testClient } from './support/test-client.ts';
import { rowInserter } from './support/test-data.ts';
import { createTestDatabase } from './support/test-database.ts';
import { createSignedInUser, type SignedInUser } from './support/test-users.ts';

const { organizationId } = loadConfig({});

let admin: Client;
let app: INestApplication<Server>;
let db: DbService;
let journals: JournalService;
let rules: PostingRules;
let fina: SignedInUser;
let prt: string;
let lem: string;
let stock: string;
let payable: string;

const http = testClient(() => app);
const insert = rowInserter(() => admin, organizationId);
const account = (code: string, type = 'ASSET') =>
  insert('finance.account', { code, name: code, type });

beforeAll(async () => {
  const urls = await createTestDatabase();
  admin = new Client({ connectionString: urls.admin });
  await admin.connect();
  await admin.query(`insert into core.organization (id, code, name) values ($1, 'MNM', 'Uji')`, [
    organizationId,
  ]);
  app = await startTestApp(urls.app);
  db = app.get(DbService);
  journals = app.get(JournalService, { strict: false });
  rules = app.get(PostingRules, { strict: false });
});

afterAll(async () => {
  await app?.close();
  await admin?.end();
});

beforeEach(async () => {
  await admin.query(`truncate audit.event, core.app_user, core.doc_sequence, core.business_unit,
    finance.account, finance.fiscal_period, mdm.item_type, mdm.reason_code cascade`);
  prt = await insert('core.business_unit', { code: 'PRT', name: 'Printing' });
  lem = await insert('core.business_unit', { code: 'LEM', name: 'Lem' });
  stock = await account('1-1300');
  payable = await account('2-1100', 'LIABILITY');
  fina = await createSignedInUser(admin, organizationId, {
    username: 'fina',
    roles: ['FINANCE'],
    buIds: [prt],
  });
  await http(fina, 'post', 'fiscal-periods', { year: 2025 }).expect(204);
});

const periods = async () => (await http(fina, 'get', 'fiscal-periods').expect(200)).body;
const period = async (month: string) =>
  (await periods()).find((row: { month: string }) => row.month === `${month}-01`);
const close = async (month: string) =>
  http(fina, 'post', `fiscal-periods/${(await period(month)).id}/close`);

const line = (accountId: string, debit: string, credit: string, businessUnitId = prt) => ({
  accountId,
  businessUnitId,
  debit,
  credit,
});
const journal = (changes: Partial<JournalInput> = {}): JournalInput => ({
  journalDate: '2025-01-15',
  businessUnitId: prt,
  description: 'Uji',
  source: { type: 'UJI', id: randomUUID() },
  lines: [line(stock, '100.10', '0'), line(payable, '0', '100.10')],
  ...changes,
});
const post = (input = journal()) => db.run(fina, (tx) => journals.post(tx, fina, input));

describe('JournalService', () => {
  it('mencatat jurnal seimbang dengan nomor per BU dan tahun jurnal', async () => {
    expect(await post()).toMatchObject({ journalNo: 'JV-PRT-2025-0001' });
    expect(await post(journal({ businessUnitId: lem }))).toMatchObject({
      journalNo: 'JV-LEM-2025-0001',
    });
  });

  it('menolak jurnal tidak seimbang, periode belum dibuka, dan sumber ganda', async () => {
    const lines = [line(stock, '100', '0'), line(payable, '0', '99.99')];
    await expect(post(journal({ lines }))).rejects.toThrow('Jurnal UJI tidak seimbang');
    await expect(post(journal({ journalDate: '2024-12-31' }))).rejects.toMatchObject({
      response: { code: 'PERIOD_MISSING' },
    });
    const input = journal();
    await post(input);
    await expect(post(input)).rejects.toMatchObject({ code: 'P2002' });
  });

  it('jurnal balik menukar sisi, sekali saja, dan jurnal asal tidak berubah', async () => {
    const { id } = await post();
    const reverse = () =>
      db.run(fina, (tx) =>
        journals.reverse(tx, fina, id, { journalDate: '2025-02-01', description: 'Koreksi' }),
      );
    const reversal = await reverse();
    const { body } = await http(fina, 'get', `journals/${reversal.id}`).expect(200);
    expect(body).toMatchObject({
      reverses: { id },
      reversedBy: null,
      lines: [
        { account: { code: '1-1300' }, debit: '0.00', credit: '100.10' },
        { account: { code: '2-1100' }, debit: '100.10', credit: '0.00' },
      ],
    });
    await expect(reverse()).rejects.toMatchObject({ response: { code: 'ALREADY_REVERSED' } });
  });
});

describe('penjagaan di database', () => {
  /** Menulis langsung sebagai role aplikasi, tanpa lewat JournalService. */
  const write = (lines: [string, string][], header = {}) =>
    db.run(fina, async (tx: Tx) => {
      const { id: fiscalPeriodId } = await tx.fiscalPeriod.findFirstOrThrow({
        where: { month: new Date('2025-01-01') },
      });
      const { id } = await tx.journal.create({
        data: {
          organizationId,
          journalNo: randomUUID(),
          journalDate: new Date('2025-01-15'),
          fiscalPeriodId,
          businessUnitId: prt,
          description: 'Uji',
          sourceType: 'UJI',
          sourceId: randomUUID(),
          total: '10',
          createdBy: fina.userId,
          ...header,
        },
      });
      await tx.journalLine.createMany({
        data: lines.map(([debit, credit], index) => ({
          organizationId,
          journalId: id,
          lineNo: index + 1,
          accountId: stock,
          businessUnitId: prt,
          debit,
          credit,
        })),
      });
      return id;
    });

  it('menolak jurnal kosong, tidak seimbang, dan baris dua sisi', async () => {
    await expect(write([])).rejects.toThrow('JOURNAL_UNBALANCED');
    await expect(
      write([
        ['10', '0'],
        ['0', '9.99'],
      ]),
    ).rejects.toThrow('JOURNAL_UNBALANCED');
    await expect(write([['10', '10']])).rejects.toThrow('journal_line_amount_ck');
    expect((await http(fina, 'get', 'journals')).body.total).toBe(0);
  });

  it('menolak tanggal di luar periodenya dan periode yang sudah ditutup', async () => {
    const lines: [string, string][] = [
      ['10', '0'],
      ['0', '10'],
    ];
    const outside = { journalDate: new Date('2025-02-01') };
    await expect(write(lines, outside)).rejects.toThrow('PERIOD_CLOSED');
    await expect(write(lines)).resolves.toBeDefined();
    await close('2025-01').then(({ status }) => expect(status).toBe(204));
    await expect(write(lines)).rejects.toThrow('PERIOD_CLOSED');
  });

  it('jurnal tidak bisa diubah, dihapus, atau ditambah barisnya, juga oleh pemilik tabel', async () => {
    const { id } = await post();
    await expect(admin.query('update finance.journal set total = 1')).rejects.toThrow('IMMUTABLE');
    await expect(admin.query('delete from finance.journal_line')).rejects.toThrow('IMMUTABLE');
    await expect(
      db.run(fina, (tx) =>
        tx.journalLine.createMany({
          data: [line(stock, '5', '0'), line(payable, '0', '5')].map((row, index) => ({
            ...row,
            organizationId,
            journalId: id,
            lineNo: index + 3,
          })),
        }),
      ),
    ).rejects.toThrow('JOURNAL_UNBALANCED');
  });
});

describe('Periode', () => {
  it('dibuka per tahun berurutan, ditutup berurutan, dan dibuka lagi dari belakang', async () => {
    const director = await createSignedInUser(admin, organizationId, {
      username: 'dira',
      roles: ['DIRECTOR'],
      buIds: [prt],
    });
    expect(await periods()).toHaveLength(12);
    const skipped = await http(fina, 'post', 'fiscal-periods', { year: 2027 });
    expect(skipped.body.code).toBe('FISCAL_YEAR_ORDER');

    expect((await close('2025-02')).body.code).toBe('PERIOD_NOT_CLOSABLE');
    expect((await close('2025-01')).status).toBe(204);
    expect((await close('2025-02')).status).toBe(204);
    await expect(post()).rejects.toMatchObject({ response: { code: 'PERIOD_CLOSED' } });

    const reopen = async (month: string, body = { reason: 'Koreksi' }) =>
      http(fina, 'post', `fiscal-periods/${(await period(month)).id}/reopen`, body);
    expect((await reopen('2025-01')).body.code).toBe('PERIOD_NOT_REOPENABLE');
    expect((await reopen('2025-02', { reason: ' ' })).status).toBe(400);
    for (const month of ['2025-02', '2025-01']) {
      expect((await reopen(month)).status).toBe(204);
      expect(await period(month)).toMatchObject({ status: 'CLOSED' });
      const [step] = (await http(director, 'get', 'approvals/inbox')).body;
      await http(director, 'post', `approvals/steps/${step.stepId}/approve`, {}).expect(204);
      expect(await period(month)).toMatchObject({ status: 'OPEN' });
    }
    await expect(post()).resolves.toBeDefined();
  });

  it('bulan yang belum lewat tidak bisa ditutup', async () => {
    await admin.query(`update finance.fiscal_period
      set month = month + make_interval(years => extract(year from now() at time zone 'Asia/Jakarta')::int - 2024)`);
    expect((await periods()).some((row: { canClose: boolean }) => row.canClose)).toBe(false);
  });

  it('penutupan menunggu jurnal yang sedang ditulis', async () => {
    const { id } = await period('2025-01');
    const posted = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const posting = db.run(fina, async (tx) => {
      await journals.post(tx, fina, journal());
      posted.resolve();
      await release.promise;
    });
    await posted.promise;
    let closed = false;
    const closing = http(fina, 'post', `fiscal-periods/${id}/close`).then(({ status }) => {
      closed = true;
      return status;
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(closed).toBe(false);
    release.resolve();
    await posting;
    expect(await closing).toBe(204);
    expect(await period('2025-01')).toMatchObject({ status: 'CLOSED', journalCount: 1 });
  });
});

describe('Aturan posting', () => {
  const add = (body: object) =>
    http(fina, 'post', 'posting-rules', {
      purpose: 'MISC_IN',
      reasonCodeId: null,
      itemCategoryId: null,
      businessUnitId: null,
      accountId: stock,
      ...body,
    });

  it('yang paling khusus didahulukan; tanpa aturan ditolak', async () => {
    const itemTypeId = await insert('mdm.item_type', {
      code: 'RM',
      name: 'Bahan',
      stockable: true,
      lot_control: false,
    });
    const category = (code: string) =>
      insert('mdm.item_category', { code, name: code, item_type_id: itemTypeId });
    const [hvs, tnt] = [await category('HVS'), await category('TNT')];
    const reason = await insert('mdm.reason_code', { code: 'BEG', name: 'Awal', direction: 'IN' });
    const accountOf = (key: object) =>
      db.run(fina, (tx) =>
        rules.accountFor(tx, {
          purpose: 'MISC_IN',
          itemCategoryId: hvs,
          businessUnitId: prt,
          ...key,
        }),
      );

    await expect(accountOf({})).rejects.toMatchObject({
      response: { code: 'POSTING_RULE_MISSING' },
    });
    const byUnit = await account('A');
    const byCategory = await account('B');
    const byBoth = await account('C');
    const byReason = await account('D');
    await add({}).expect(204);
    await add({ businessUnitId: prt, accountId: byUnit }).expect(204);
    await add({ itemCategoryId: hvs, accountId: byCategory }).expect(204);
    await add({ reasonCodeId: reason, accountId: byReason }).expect(204);
    expect(await accountOf({ itemCategoryId: tnt, businessUnitId: lem })).toBe(stock);
    expect(await accountOf({ itemCategoryId: tnt })).toBe(byUnit);
    expect(await accountOf({})).toBe(byCategory);
    await add({ itemCategoryId: hvs, businessUnitId: prt, accountId: byBoth }).expect(204);
    expect(await accountOf({})).toBe(byBoth);
    expect(await accountOf({ reasonCodeId: reason })).toBe(byReason);
    await expect(accountOf({ purpose: 'ISSUE' })).rejects.toBeDefined();
  });

  it('kombinasi unik, alasan hanya untuk transaksi lain-lain, dan akunnya tidak bisa nonaktif', async () => {
    await add({}).expect(204);
    expect((await add({ accountId: payable })).body.code).toBe('POSTING_RULE_EXISTS');
    const reason = await insert('mdm.reason_code', { code: 'BEG', name: 'Awal', direction: 'IN' });
    expect((await add({ purpose: 'ISSUE', reasonCodeId: reason })).body.code).toBe(
      'REASON_NOT_APPLICABLE',
    );
    const off = { version: 1, active: false };
    expect((await http(fina, 'put', `accounts/${stock}/active`, off)).body.code).toBe(
      'STILL_IN_USE',
    );
    const [rule] = (await http(fina, 'get', 'posting-rules')).body.items;
    const change = { version: 1, accountId: payable };
    await http(fina, 'put', `posting-rules/${rule.id}`, change).expect(204);
    await http(fina, 'put', `accounts/${stock}/active`, off).expect(204);
    expect((await add({ purpose: 'ISSUE' })).body.code).toBe('PARENT_INACTIVE');
  });
});

describe('Membaca jurnal', () => {
  it('hanya jurnal yang menyentuh BU user; jurnal antar BU terlihat keduanya', async () => {
    await post(journal({ description: 'Printing' }));
    await post(
      journal({
        businessUnitId: lem,
        description: 'Lem saja',
        lines: [line(stock, '1', '0', lem), line(payable, '0', '1', lem)],
      }),
    );
    const between = await post(
      journal({
        businessUnitId: lem,
        description: 'Antar BU',
        lines: [line(stock, '1', '0', prt), line(stock, '0', '1', lem)],
      }),
    );
    const listed = async (as: SignedInUser, query = '') =>
      (await http(as, 'get', `journals${query}`).expect(200)).body.items.map(
        (row: { description: string }) => row.description,
      );
    expect(await listed(fina)).toEqual(['Antar BU', 'Printing']);
    expect(await listed(fina, '?search=print')).toEqual(['Printing']);
    expect(await listed(fina, '?from=2025-02-01')).toEqual([]);
    expect(await listed(fina, `?businessUnitId=${lem}`)).toEqual(['Antar BU']);

    const other = await createSignedInUser(admin, organizationId, {
      username: 'fitri',
      roles: ['FINANCE'],
      buIds: [lem],
    });
    expect(await listed(other)).toEqual(['Antar BU', 'Lem saja']);
    const { body } = await http(other, 'get', `journals/${between.id}`).expect(200);
    expect(body.lines).toHaveLength(2);
    const [hidden] = (await http(fina, 'get', 'journals?search=Printing')).body.items;
    await http(other, 'get', `journals/${hidden.id}`).expect(404);
  });
});
