import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import { reconcile } from '../../src/modules/closing/subledgers.js';
import { sourceOf } from '../../src/modules/finance/journal-sources.js';
import type { PostingPurpose } from '../../src/modules/finance/finance.dto.js';
import { StockPostingService } from '../../src/modules/inventory/stock-posting.service.js';
import type { StockMove } from '../../src/modules/inventory/stock.types.js';
import type { RoleCode } from '../../src/platform/auth/roles.js';
import { loadConfig } from '../../src/platform/config/app-config.js';
import { DbService } from '../../src/platform/db/db.service.js';
import { startTestApp } from './test-app.ts';
import { testClient } from './test-client.ts';
import { rowInserter } from './test-data.ts';
import { createTestDatabase } from './test-database.ts';
import { createSignedInUser, type SignedInUser } from './test-users.ts';

export const { organizationId } = loadConfig({});

/** Tahun lalu, supaya tanggalnya selalu sudah lewat. */
export const YEAR = new Date().getUTCFullYear() - 1;
export const DAY = `${YEAR}-03-10`;

export type Id = Record<string, string>;

/**
 * Aplikasi dengan master, akun, dan aturan posting yang cukup untuk mencatat stok.
 * Diisi ulang sebelum setiap test. Panggil sekali di awal file test.
 */
export function stockFixture() {
  let admin: Client;
  let app: INestApplication<Server>;
  let appUrl: string;
  const insert = rowInserter(() => admin, organizationId);
  const http = testClient(() => app);
  const bu: Id = {};
  const loc: Id = {};
  const item: Id = {};
  const reason: Id = {};
  const account: Id = {};
  const dept: Id = {};
  const other: Id = {};
  const users = {} as Record<'gudang' | 'qc' | 'fina' | 'gudangEng', SignedInUser>;

  const user = (username: string, roles: RoleCode[], units: string[] = []) =>
    createSignedInUser(admin, organizationId, {
      username,
      roles,
      buIds: units.map((code) => bu[code]!),
    });

  beforeAll(async () => {
    const urls = await createTestDatabase();
    admin = new Client({ connectionString: urls.admin });
    await admin.connect();
    await admin.query(`insert into core.organization (id, code, name) values ($1, 'MNM', 'Uji')`, [
      organizationId,
    ]);
    appUrl = urls.app;
    app = await startTestApp(urls.app);
  });

  afterAll(async () => {
    await app?.close();
    await admin?.end();
  });

  beforeEach(async () => {
    await admin.query(`truncate audit.event, core.app_user, core.doc_sequence, core.business_unit,
      finance.account, finance.fiscal_period, mdm.item_type, mdm.reason_code, mdm.uom,
      mdm.payment_term, workflow.approval_instance cascade`);
    for (const code of ['PRT', 'ENG', 'LEM']) {
      bu[code] = await insert('core.business_unit', { code, name: code });
      dept[code] = await insert('mdm.department', {
        code: `D-${code}`,
        name: `Departemen ${code}`,
        business_unit_id: bu[code],
      });
    }
    // Gudang Printing dan Lem satu alamat; Engineering di tempat lain.
    for (const [code, address] of [
      ['PRT', 'Jalan A'],
      ['ENG', 'Jalan B'],
      ['LEM', 'Jalan A'],
    ] as const) {
      const warehouse = await insert('mdm.warehouse', {
        code: `WH-${code}`,
        name: `Gudang ${code}`,
        business_unit_id: bu[code],
        address,
      });
      other[`WH-${code}`] = warehouse;
      for (const type of LOCATIONS) {
        loc[`${code}-${type}`] = await insert('mdm.location', {
          code: `${code}-${type}`,
          name: `${code} ${type}`,
          warehouse_id: warehouse,
          type,
        });
      }
    }
    loc.BIN = await insert('mdm.location', {
      code: 'PRT-BIN',
      name: 'Rak',
      warehouse_id: other['WH-PRT'],
      type: 'RM',
      bin_control: true,
    });
    other.bin = await insert('mdm.bin', { code: 'A01', location_id: loc.BIN });
    other.term = await insert('mdm.payment_term', { code: 'NET30', name: '30 hari', days: 30 });
    other.customer = await insert('mdm.customer', {
      code: 'C1',
      name: 'Customer',
      payment_term_id: other.term,
    });
    other.vendor = await insert('mdm.vendor', {
      code: 'V1',
      name: 'Vendor',
      type: 'GOODS',
      payment_term_id: other.term,
    });
    other.kg = await insert('mdm.uom', { code: 'KG', name: 'Kilogram' });
    other.rim = await insert('mdm.uom', { code: 'RIM', name: 'Rim' });
    const type = await insert('mdm.item_type', {
      code: 'RM',
      name: 'Bahan',
      stockable: true,
      lot_control: false,
    });
    const category = (code: string, status: string) =>
      insert('mdm.item_category', {
        code,
        name: code,
        item_type_id: type,
        default_lot_status: status,
      });
    other.plain = await category('BHN', 'PASS');
    other.inspected = await category('HVS', 'QUARANTINE');
    for (const [name, code, itemCategory, stockable, lot] of [
      ['TINTA', 'RM.BHN.0000000001', other.plain, true, false],
      ['OLI', 'RM.BHN.0000000002', other.plain, true, false],
      ['KERTAS', 'RM.HVS.0000000001', other.inspected, true, true],
      ['JASA', 'RM.BHN.0000000003', other.plain, false, false],
    ] as const) {
      item[name] = await insert('mdm.item', {
        code,
        name: `Item ${name}`,
        item_category_id: itemCategory,
        uom_id: other.kg,
        stockable,
        lot_control: lot,
        cost_class: 'UNM',
      });
    }
    for (const [code, direction, zero, customer] of [
      ['BEG', 'IN', false, false],
      ['ADJ', 'BOTH', false, false],
      ['MUSNAH', 'OUT', false, false],
      ['AVAL', 'IN', true, false],
      ['SP2ND', 'IN', true, false],
      ['TOLLIN', 'IN', true, true],
      ['TOLLOUT', 'OUT', true, true],
    ] as const) {
      reason[code] = await insert('mdm.reason_code', {
        code,
        name: code,
        direction,
        zero_value: zero,
        customer_owned: customer,
      });
    }
    for (const [code, accountType, purposes] of ACCOUNTS) {
      account[code] = await insert('finance.account', { code, name: code, type: accountType });
      for (const purpose of purposes) {
        await insert('finance.posting_rule', { purpose, account_id: account[code] });
      }
    }
    for (let month = 1; month <= 12; month++) {
      await insert('finance.fiscal_period', { month: `${YEAR}-${month}-01` });
      await insert('finance.fiscal_period', { month: `${YEAR + 1}-${month}-01` });
    }
    users.gudang = await user('gudang', ['WAREHOUSE'], ['PRT', 'LEM']);
    users.gudangEng = await user('gudang-eng', ['WAREHOUSE'], ['ENG']);
    users.qc = await user('qcuser', ['QC_SUPERVISOR'], ['PRT', 'LEM']);
    users.fina = await user('fina', ['FINANCE'], ['PRT', 'LEM', 'ENG']);
  });

  /** Setiap jurnal bisa ditelusuri ke dokumennya, kecuali yang memang tidak punya (REQ-24.5). */
  const expectSources = async () => {
    const { rows } = await admin.query(
      `select j.source_type as "sourceType", j.source_id as "sourceId"
         from finance.journal j
        where j.source_type not in ('UJI', 'JOURNAL_REVERSAL', 'YEAR_CLOSING')
          and not exists (select from inventory.stock_ledger t
                           where t.posting_id = j.source_id
                             and (t.source_type is null or t.source_type in ('QC', 'UJI')))`,
    );
    const lost = await app.get(DbService).run(users.fina, async (tx) => {
      const missing: string[] = [];
      for (const row of rows) {
        if (!(await sourceOf(tx, row))) missing.push(row.sourceType);
      }
      return missing;
    });
    expect(lost).toEqual([]);
  };

  let tampered = false;
  /** Untuk tes yang mengubah buku atau dokumennya langsung di database. */
  const allowMismatch = () => {
    tampered = true;
  };
  beforeEach(() => {
    tampered = false;
  });
  /** Setiap buku pembantu harus cocok dengan buku besar, apa pun yang dilakukan tesnya. */
  afterEach(async () => {
    if (tampered) return;
    await expectSources();
    const books = await app.get(DbService).run(users.fina, reconcile);
    expect(
      books
        .filter(({ subledger, ledger }) => !subledger.equals(ledger))
        .map(({ purposes, subledger, ledger }) => `${purposes}: ${subledger} / ${ledger}`),
    ).toEqual([]);
  });

  const join = (as: SignedInUser, code: string) =>
    insert('core.user_department', { user_id: as.userId, department_id: dept[code] });

  /** Menyetujui langkah approval yang menunggu, sebagai user itu. */
  const approve = async (docId: string, as: SignedInUser) => {
    const { body } = await http(as, 'get', 'approvals/inbox').expect(200);
    const step = body.find((row: { docId: string }) => row.docId === docId);
    return http(as, 'post', `approvals/steps/${step?.stepId ?? docId}/approve`, {});
  };

  const db = () => app.get(DbService);

  /** Memposting langsung lewat service, seperti modul lain. */
  const post = (moves: StockMove[], as = users.gudang, txnDate = DAY) =>
    db().run(as, (tx) =>
      app.get(StockPostingService, { strict: false }).post(tx, as, { txnDate, moves }),
    );

  /** Mengisi stok awal. */
  const receive = (code: string, qty: string, unitCost: string, more: Partial<StockMove> = {}) =>
    post([
      {
        txnType: 'RECEIPT',
        itemId: item[code]!,
        qty,
        unitCost,
        locationId: loc['PRT-RM']!,
        ...more,
      },
    ]);

  const number = async (query: string, values: unknown[] = []): Promise<string> =>
    (await admin.query<{ n: string }>(query, values)).rows[0]?.n ?? '';

  const onHand = (code: string, location: string) =>
    number(
      `select coalesce(sum(qty_on_hand), 0)::float8::text as n from inventory.stock_balance
        where item_id = $1 and location_id = $2`,
      [item[code], loc[location]],
    );

  /** Saldo debit satu akun, untuk satu Job bila disebut. */
  const balanceOf = (code: string, jobId: string | null = null) =>
    number(
      `select coalesce(sum(l.debit - l.credit), 0)::float8::text as n
         from finance.journal_line l join finance.account a on a.id = l.account_id
        where a.code = $1 and ($2::uuid is null or l.job_id = $2)`,
      [code, jobId],
    );

  /** Ledger, nilai per BU, dan akun persediaan di GL harus selalu sama. */
  const expectReconciled = async () => {
    const { rows } = await admin.query(`
      select u.code,
             (select coalesce(sum(value), 0) from inventory.stock_ledger
               where business_unit_id = u.id) as ledger,
             (select coalesce(sum(total_value), 0) from inventory.item_valuation
               where business_unit_id = u.id) as valuation,
             (select coalesce(sum(debit - credit), 0)
                from finance.journal_line l join finance.account a on a.id = l.account_id
               where l.business_unit_id = u.id and a.code = 'PERSEDIAAN') as gl
        from core.business_unit u order by 1`);
    for (const { code, ledger, valuation, gl } of rows) {
      const values = [ledger, valuation, gl].map(Number);
      expect({ code, values }).toEqual({ code, values: [values[0], values[0], values[0]] });
    }
    const { rows: wrong } = await admin.query(`
      select coalesce(b.item_id, l.item_id) as item_id
        from (select item_id, location_id, bin_id, lot_id, owner_customer_id,
                     sum(qty_on_hand) as qty
                from inventory.stock_balance group by 1, 2, 3, 4, 5) b
        full join (select item_id, location_id, bin_id, lot_id, owner_customer_id, sum(qty) as qty
                from inventory.stock_ledger group by 1, 2, 3, 4, 5) l
          on (b.item_id, b.location_id) = (l.item_id, l.location_id)
         and b.bin_id is not distinct from l.bin_id and b.lot_id is not distinct from l.lot_id
         and b.owner_customer_id is not distinct from l.owner_customer_id
       where coalesce(b.qty, 0) <> coalesce(l.qty, 0)`);
    expect(wrong).toEqual([]);
  };

  return {
    http,
    user,
    users,
    join,
    approve,
    insert,
    post,
    receive,
    number,
    onHand,
    balanceOf,
    expectReconciled,
    allowMismatch,
    appUrl: () => appUrl,
    db,
    service: <T>(type: abstract new (...args: never[]) => T): T =>
      app.get<T>(type as never, { strict: false }),
    query: (text: string, values?: unknown[]) => admin.query(text, values),
    bu,
    loc,
    item,
    reason,
    account,
    dept,
    other,
  };
}

const LOCATIONS = [
  'RM',
  'WIP_STAGING',
  'FG',
  'HOLD',
  'WASTE',
  'AVAL',
  'SPAREPART',
  'SPAREPART_2ND',
  'IN_TRANSIT',
  'DEPT_LOAN',
];

const ACCOUNTS: [string, string, PostingPurpose[]][] = [
  ['PERSEDIAAN', 'ASSET', ['INVENTORY']],
  ['GRIR', 'LIABILITY', ['RECEIPT']],
  ['UTANG', 'LIABILITY', ['PAYABLE']],
  ['UMVENDOR', 'ASSET', ['VENDOR_ADVANCE']],
  ['PIUTANG', 'ASSET', ['RECEIVABLE']],
  ['RETENSI', 'ASSET', ['RETENTION']],
  ['KONTRAK', 'ASSET', ['CONTRACT_BALANCE']],
  ['UMCUSTOMER', 'LIABILITY', ['CUSTOMER_ADVANCE']],
  ['RETUR', 'REVENUE', ['SALES_RETURN']],
  ['WIP', 'ASSET', ['WIP']],
  ['SERAP', 'EXPENSE', ['MACHINE_ABSORBED', 'LABOUR_ABSORBED', 'OVERHEAD_ABSORBED']],
  ['HPP', 'EXPENSE', ['COGS']],
  ['PROYEK', 'EXPENSE', ['PROJECT_COST']],
  ['RUGIPROYEK', 'EXPENSE', ['PROJECT_LOSS']],
  ['LABA', 'EQUITY', ['RETAINED_EARNINGS']],
  ['CADANGAN', 'LIABILITY', ['LOSS_PROVISION']],
  ['PENDAPATAN', 'REVENUE', ['REVENUE']],
  ['BELUMTAGIH', 'ASSET', ['UNBILLED']],
  ['BEBAN', 'EXPENSE', ['ISSUE', 'MISC_OUT']],
  ['AWAL', 'EQUITY', ['MISC_IN']],
  ['SELISIH', 'EXPENSE', ['COUNT_ADJ_IN', 'COUNT_ADJ_OUT', 'COST_VARIANCE']],
];
