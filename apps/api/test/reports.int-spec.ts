import { describe, expect, it } from 'vitest';
import { reconcileStock } from '../scripts/reconcile.ts';
import { REPORTS } from '../src/modules/reports/report-definitions.js';
import { purchasing } from './support/purchasing.ts';
import { DAY, organizationId, stockFixture, YEAR } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const p = purchasing(f);
const { http, item, users, loc, bu, other, dept } = f;

interface Report {
  columns: { label: string; type: string }[];
  rows: (string | null)[][];
  totals: (string | null)[];
  total: number;
  businessUnits: string[];
}
const run = async (key: string, as: SignedInUser = users.fina, query = ''): Promise<Report> =>
  (await http(as, 'get', `reports/${key}${query}`).expect(200)).body;
/** Baris sebagai objek menurut judul kolomnya. */
const rowsOf = ({ columns, rows }: Report) =>
  rows.map((row) => Object.fromEntries(row.map((cell, index) => [columns[index]!.label, cell])));
const read = async (...args: Parameters<typeof run>) => rowsOf(await run(...args));

describe('laporan', () => {
  it('semua laporan bisa dijalankan, juga saat belum ada data', async () => {
    const auditor = await f.user('auditor', ['AUDITOR']);
    const { body } = await http(auditor, 'get', 'reports').expect(200);
    expect(body.map(({ key }: { key: string }) => key)).toEqual(Object.keys(REPORTS));
    for (const key of Object.keys(REPORTS)) {
      const { columns, total } = await run(key, auditor);
      expect(columns).toHaveLength(REPORTS[key]!.columns.length);
      expect(total).toBe(key === 'rekonsiliasi-stok-gl' ? 3 : 0);
    }
  });

  it('REQ-6.1: saldo per lokasi, dan penanda minimum memakai stok perusahaan di semua BU', async () => {
    await f.query(`update mdm.item set min_stock = 12 where id = $1`, [item.TINTA]);
    await f.query(`update mdm.item set min_stock = 3 where id = $1`, [item.OLI]);
    await f.receive('TINTA', '10', '50');
    await f.post([
      {
        txnType: 'MISC_IN',
        itemId: item.TINTA!,
        qty: '5',
        locationId: loc['PRT-RM']!,
        reasonCodeId: f.reason.TOLLIN,
        ownerCustomerId: other.customer,
        reference: 'SJ-9',
      },
    ]);
    expect(await read('stok-on-hand', users.gudang)).toMatchObject([
      { Qty: '10', 'Milik customer': null, 'Di bawah min.': 'Ya', Lokasi: 'PRT-RM' },
      { Qty: '5', 'Milik customer': 'Customer', 'Di bawah min.': 'Tidak' },
    ]);
    // OLI tidak punya saldo sama sekali.
    const low = async () => (await read('stok-minimum')).map((row) => row['Nama item']);
    expect(await low()).toEqual(['Item TINTA', 'Item OLI']);
    await f.receive('TINTA', '2', '50', { locationId: loc['ENG-RM']! });
    expect(await low()).toEqual(['Item OLI']);
    expect((await read('stok-on-hand', users.gudang))[0]).toMatchObject({
      'Di bawah min.': 'Tidak',
    });

    expect(await read('stok-customer', users.gudang)).toMatchObject([
      { Customer: 'Customer', Qty: '5', 'Terakhir diterima': DAY, 'Surat jalan': 'SJ-9' },
    ]);
  });

  it('REQ-6.2: saldo berjalan kartu stok tetap benar walau disaring', async () => {
    await f.receive('TINTA', '10', '50');
    await f.post(
      [
        {
          txnType: 'ISSUE',
          itemId: item.TINTA!,
          qty: '2.5',
          locationId: loc['PRT-RM']!,
          departmentId: dept.PRT,
        },
      ],
      users.gudang,
      `${YEAR}-04-01`,
    );
    await f.receive('TINTA', '7', '50', { locationId: loc['LEM-RM']! });
    await f.receive('OLI', '3', '50');
    const card = async (query = '') =>
      (await read('kartu-stok', users.gudang, query)).map((row) => [
        row['Nama item'],
        row.BU,
        row.Masuk,
        row.Keluar,
        row.Saldo,
      ]);
    expect(await card()).toEqual([
      ['Item TINTA', 'LEM', '7', '0', '7'],
      ['Item TINTA', 'PRT', '10', '0', '10'],
      ['Item TINTA', 'PRT', '0', '2.5', '7.5'],
      ['Item OLI', 'PRT', '3', '0', '3'],
    ]);
    expect(await card(`?from=${YEAR}-04-01&to=${YEAR}-04-01`)).toEqual([
      ['Item TINTA', 'PRT', '0', '2.5', '7.5'],
    ]);
    expect(await card(`?to=${DAY}`)).toHaveLength(3);
    expect(await card(`?businessUnitId=${bu.LEM}`)).toHaveLength(1);
    expect(await card('?search=item%20oli')).toHaveLength(1);
    // Tanda % dari user dicari apa adanya.
    expect(await card('?search=%25')).toEqual([]);
    expect(await card('?page=2&pageSize=3')).toEqual([['Item OLI', 'PRT', '3', '0', '3']]);
  });

  it('REQ-6.3: hanya BU yang boleh dibaca, dan hanya laporan sesuai role', async () => {
    await f.receive('TINTA', '10', '50');
    await f.receive('TINTA', '4', '50', { locationId: loc['ENG-RM']! });
    const total = async (as: SignedInUser, query = '') =>
      (await run('stok-on-hand', as, query)).total;
    expect([await total(users.gudang), await total(users.gudangEng)]).toEqual([1, 1]);
    expect(await total(users.fina)).toBe(2);
    expect(await total(users.gudang, `?businessUnitId=${bu.ENG}`)).toBe(0);
    expect((await run('stok-on-hand', users.gudang)).businessUnits).toEqual(['LEM', 'PRT']);

    const { body } = await http(users.gudang, 'get', 'reports').expect(200);
    expect(body.map(({ key }: { key: string }) => key)).not.toContain('nilai-persediaan');
    for (const path of ['nilai-persediaan', 'rekonsiliasi-stok-gl/export']) {
      const response = await http(users.gudang, 'get', `reports/${path}`).expect(403);
      expect(response.body.code).toBe('REPORT_FORBIDDEN');
    }
    await http(users.gudang, 'get', 'reports/toString').expect(404);
  });

  it('REQ-6.4: tools yang dipinjam beserta keterlambatannya', async () => {
    await f.receive('TINTA', '3', '50');
    const balance = await f.number('select id::text as n from inventory.stock_balance');
    const loan = await f.insert('inventory.tool_loan', {
      loan_no: 'TL-1',
      status: 'BORROWED',
      department_id: dept.PRT,
      from_location_id: loc['PRT-RM'],
      borrower_name: 'Budi',
      planned_return_date: new Date(Date.now() - 3 * 86_400_000),
      requested_by: users.gudang.userId,
    });
    await f.insert('inventory.tool_loan_line', {
      loan_id: loan,
      line_no: 1,
      balance_id: balance,
      qty: 1,
    });
    const [row] = await read('peminjaman-tools', users.gudang);
    expect(row).toMatchObject({ Peminjam: 'Budi', Qty: '1' });
    expect(Number(row!['Hari terlambat'])).toBeGreaterThanOrEqual(2);
    await f.query(`update inventory.tool_loan set status = 'RETURNED', actual_return_date = now()`);
    expect(await read('peminjaman-tools', users.gudang)).toEqual([]);
  });

  it('REQ-6.5: hanya baris opname yang berbeda, beserta analisanya', async () => {
    await f.receive('TINTA', '10', '50');
    await f.receive('OLI', '10', '50');
    const count = await f.insert('inventory.stock_count', {
      count_no: 'SC-1',
      status: 'POSTED',
      month: `${YEAR}-03-01`,
      warehouse_id: other['WH-PRT'],
      snapshot_at: new Date(),
      created_by: users.fina.userId,
    });
    const line = async (code: string, counted: number | null) =>
      f.insert('inventory.stock_count_line', {
        count_id: count,
        tag_no: `T-${code}`,
        balance_id: await f.number(
          'select id::text as n from inventory.stock_balance where item_id = $1',
          [item[code]],
        ),
        system_qty: 10,
        counted_qty: counted,
        variance_note: 'Tumpah',
      });
    await line('TINTA', 8.5);
    await line('OLI', 10);
    expect(await read('selisih-opname')).toMatchObject([
      {
        Nomor: 'SC-1',
        Bulan: `${YEAR}-03-01`,
        Selisih: '-1.5',
        Analisa: 'Tumpah',
        Status: 'Selesai',
      },
    ]);
  });

  it('PO terbuka menghitung sisa, dan gudang tidak melihat nilainya', async () => {
    const pr = await p.requisition([['TINTA', '10']]);
    const id = await p.make(
      'purchase-orders',
      p.orderBody([{ requisitionLineId: pr.line('TINTA'), qty: '10', unitPrice: '1000.5' }]),
    );
    expect((await run('po-terbuka')).total).toBe(0);
    await p.approveOrder(id);
    const { lines, version } = await p.get(`purchase-orders/${id}`);
    await http(users.gudang, 'post', 'goods-receipts', {
      orderId: id,
      version,
      receiptDate: DAY,
      deliveryNote: 'SJ',
      lines: [
        {
          orderLineId: lines[0].id,
          qty: '4',
          locationId: loc['PRT-RM'],
          binId: null,
          lotNo: null,
        },
      ],
    }).expect(201);
    const report = await run('po-terbuka');
    expect(rowsOf(report)).toMatchObject([
      { Dipesan: '10', Diterima: '4', Sisa: '6', 'Nilai sisa': '6003', 'Hari terlambat': '0' },
    ]);
    expect(report.totals.at(-1)).toBe('6003');
    const seen = await run('po-terbuka', users.gudang);
    expect(seen.columns.map(({ label }) => label)).not.toContain('Nilai sisa');
    expect((await read('kartu-stok'))[0]).toMatchObject({
      Dokumen: expect.stringMatching(/^GR-PRT-/),
    });
    await f.query(`update procurement.purchase_order set expected_date = current_date - 5`);
    expect(Number((await read('po-terbuka'))[0]!['Hari terlambat'])).toBeGreaterThanOrEqual(5);
  });

  it('ekspor memuat hasil filter dan tercatat di audit', async () => {
    await f.receive('TINTA', '10', '50.5');
    await f.receive('OLI', '3', '50');
    const response = await http(users.fina, 'get', 'reports/nilai-persediaan/export?search=tinta')
      .expect(200)
      .expect('content-type', 'text/csv; charset=utf-8')
      .expect(
        'content-disposition',
        `attachment; filename="nilai-persediaan-${new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10)}.csv"`,
      );
    expect(response.text).toContain('Pencarian;tinta');
    expect(response.text).toContain('Item TINTA;BHN;PRT;10;KG;50,5;505');
    expect(response.text).not.toContain('Item OLI');
    const { rows } = await f.query(
      `select actor_user_id, details from audit.event where action = 'report.exported'`,
    );
    expect(rows).toEqual([
      {
        actor_user_id: users.fina.userId,
        details: { key: 'nilai-persediaan', rows: 1, filters: { search: 'tinta' } },
      },
    ]);
    const pemohon = await f.user('pemohon', ['DEPT_USER'], ['PRT']);
    await http(pemohon, 'get', 'reports/stok-on-hand').expect(200);
    await http(pemohon, 'get', 'reports/stok-on-hand/export').expect(403);
  });
});

describe('rekonsiliasi stok ke GL', () => {
  const differences = async () =>
    (await read('rekonsiliasi-stok-gl')).map((row) => [
      row.BU,
      row['Ledger stok'],
      row.Selisih,
      row['Saldo qty berbeda'],
    ]);

  it('selisihnya nol setelah barang masuk, keluar, dan transaksi balik', async () => {
    const [received] = await f.receive('TINTA', '7', '33.33');
    await f.receive('KERTAS', '3', '10', { lotNo: 'L-1' });
    await f.post([
      {
        txnType: 'ISSUE',
        itemId: item.TINTA!,
        qty: '3',
        locationId: loc['PRT-RM']!,
        departmentId: dept.PRT,
      },
    ]);
    expect(received).toBeDefined();
    await f.receive('TINTA', '1', '9', { locationId: loc['PRT-WASTE']!, unitCost: null });
    expect(await differences()).toEqual([
      ['ENG', '0', '0', '0'],
      ['LEM', '0', '0', '0'],
      ['PRT', '163.32', '0', '0'],
    ]);
    const results = await reconcileStock(f.appUrl(), organizationId);
    expect(results.every(({ matched }) => matched)).toBe(true);
    expect((await run('riwayat-rekonsiliasi')).total).toBe(3);
  });

  it('nilai atau qty yang diubah di luar aplikasi ketahuan, dan tercatat di riwayat', async () => {
    await f.receive('TINTA', '10', '50');
    await f.query(`update inventory.item_valuation set total_value = total_value + 25`);
    expect((await differences())[2]).toEqual(['PRT', '500', '25', '0']);
    await f.query(`update inventory.item_valuation set total_value = 500, qty = 11`);
    expect((await differences())[2]).toEqual(['PRT', '500', '0', '1']);
    await f.query(`update inventory.stock_balance set qty_on_hand = 9`);
    const results = await reconcileStock(f.appUrl(), organizationId);
    expect(results.map(({ businessUnit, matched }) => [businessUnit, matched])).toEqual([
      ['ENG', true],
      ['LEM', true],
      ['PRT', false],
    ]);
    const printing = (await read('riwayat-rekonsiliasi')).find((row) => row.BU === 'PRT');
    expect(printing).toMatchObject({ Selisih: '0', 'Saldo qty berbeda': '2' });
    await expect(f.query('delete from finance.stock_reconciliation')).rejects.toThrow();
  });
});
