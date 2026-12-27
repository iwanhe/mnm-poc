import { describe, expect, it } from 'vitest';
import { StockPostingService } from '../src/modules/inventory/stock-posting.service.js';
import type { StockMove } from '../src/modules/inventory/stock.types.js';
import { DAY, stockFixture, YEAR } from './support/stock-fixture.ts';

const f = stockFixture();
const { item, loc, reason, users } = f;

const move = (changes: Partial<StockMove> = {}): StockMove => ({
  txnType: 'ISSUE',
  itemId: item.TINTA!,
  qty: '1',
  locationId: loc['PRT-RM']!,
  ...changes,
});
const code = (value: string) => ({ response: { code: value } });
const reverse = (ledgerId: string, qty?: string) =>
  f.db().run(users.gudang, (tx) =>
    f.service(StockPostingService).reverse(tx, users.gudang, {
      txnDate: DAY,
      entries: [{ ledgerId, ...(qty && { qty }) }],
    }),
  );
const valuation = async (itemCode = 'TINTA', unit = 'PRT') =>
  (
    await f.query(
      `select qty::float8 as qty, total_value::float8 as value from inventory.item_valuation
        where item_id = $1 and business_unit_id = $2`,
      [item[itemCode], f.bu[unit]],
    )
  ).rows[0];
const lines = async () =>
  (
    await f.query(`select a.code, l.debit::float8 as debit, l.credit::float8 as credit
      from finance.journal_line l join finance.account a on a.id = l.account_id
     where l.journal_id = (select id from finance.journal order by id desc limit 1)
     order by l.line_no`)
  ).rows;

describe('saldo', () => {
  it('50 pengeluaran bersamaan @3 dari saldo 100: tepat 33 berhasil', async () => {
    await f.receive('TINTA', '100', '10.33');
    const results = await Promise.allSettled(
      Array.from({ length: 50 }, () => f.post([move({ qty: '3' })])),
    );
    const failed = results.filter((result) => result.status === 'rejected');
    expect(failed).toHaveLength(17);
    for (const { reason: error } of failed) expect(error).toMatchObject(code('STOCK_INSUFFICIENT'));
    expect(await f.onHand('TINTA', 'PRT-RM')).toBe('1');
    await f.expectReconciled();
  });

  it('penerimaan, pengeluaran, dan transfer bersamaan tetap cocok sampai ke GL', async () => {
    await f.receive('TINTA', '100', '7.77');
    await f.receive('OLI', '100', '3.33');
    const jobs = Array.from({ length: 45 }, (_, index) => {
      const itemId = index % 2 ? item.TINTA! : item.OLI!;
      const second = index % 2 ? item.OLI! : item.TINTA!;
      if (index % 3 === 0) {
        return f.receive('TINTA', '1.7', String(5 + index));
      }
      if (index % 3 === 1) {
        // Urutan item sengaja dibalik supaya deadlock muncul bila penguncian tidak berurutan.
        return f.post([move({ itemId, qty: '0.7' }), move({ itemId: second, qty: '0.3' })]);
      }
      return f.post([
        move({ txnType: 'TRANSFER_OUT', qty: '1.1', to: { locationId: loc['LEM-RM']! } }),
      ]);
    });
    await Promise.all(jobs);
    await f.expectReconciled();
    expect(Number(await f.onHand('TINTA', 'LEM-RM'))).toBeCloseTo(16.5);
  });

  it('REQ-5.1: pesan penolakan menyebut saldo dan permintaan', async () => {
    await f.receive('TINTA', '2.5', '10');
    await expect(f.post([move({ qty: '3' })])).rejects.toMatchObject({
      response: { message: 'Stok RM.BHN.0000000001 tidak cukup: saldo 2,5, diminta 3' },
    });
  });

  it('REQ-4.20: ledger tidak bisa diubah, juga oleh pemilik tabel', async () => {
    await f.receive('TINTA', '1', '10');
    await expect(f.query('update inventory.stock_ledger set qty = 2')).rejects.toThrow('IMMUTABLE');
    await expect(f.query('delete from inventory.stock_ledger')).rejects.toThrow('IMMUTABLE');
  });
});

describe('nilai rata-rata bergerak per BU', () => {
  it('biaya keluar memakai rata-rata; yang menghabiskan stok membawa sisa nilai', async () => {
    await f.receive('TINTA', '10', '100');
    await f.receive('TINTA', '20', '130');
    expect(await valuation()).toEqual({ qty: 30, value: 3600 });
    const [out] = await f.post([move({ qty: '7', departmentId: f.dept.PRT })]);
    expect(out!.value).toBe('840.00');
    expect(await lines()).toEqual([
      { code: 'BEBAN', debit: 840, credit: 0 },
      { code: 'PERSEDIAAN', debit: 0, credit: 840 },
    ]);

    await f.receive('OLI', '3', '3.3333');
    for (let i = 0; i < 3; i++) await f.post([move({ itemId: item.OLI! })]);
    expect(await valuation('OLI')).toEqual({ qty: 0, value: 0 });
    await f.expectReconciled();
  });

  it('pindah dalam satu BU tanpa jurnal; antar BU memindahkan nilai', async () => {
    await f.receive('TINTA', '10', '100');
    const journals = () => f.number('select count(*)::text as n from finance.journal');
    const transfer = (to: string, qty = '4') =>
      f.post([move({ txnType: 'TRANSFER_OUT', qty, to: { locationId: loc[to]! } })]);
    await transfer('PRT-WIP_STAGING');
    expect(await journals()).toBe('1');
    expect(await valuation()).toEqual({ qty: 10, value: 1000 });
    await transfer('LEM-RM');
    expect(await journals()).toBe('2');
    expect(await valuation()).toEqual({ qty: 6, value: 600 });
    expect(await valuation('TINTA', 'LEM')).toEqual({ qty: 4, value: 400 });
    await f.expectReconciled();
  });

  it('barang masuk tanpa harga memakai rata-rata, dan ditolak bila belum ada', async () => {
    const entry = move({ txnType: 'COUNT_ADJ_IN', qty: '2' });
    await expect(f.post([entry])).rejects.toMatchObject(code('COST_REQUIRED'));
    await f.receive('TINTA', '4', '25');
    await f.post([entry]);
    expect(await valuation()).toEqual({ qty: 6, value: 150 });
    await f.expectReconciled();
  });

  it('stok customer dan lokasi tanpa nilai tidak mengubah rata-rata dan tanpa jurnal', async () => {
    await f.receive('TINTA', '10', '100');
    await f.post([
      move({
        txnType: 'MISC_IN',
        qty: '5',
        reasonCodeId: reason.TOLLIN,
        ownerCustomerId: f.other.customer,
        reference: 'SJ-1',
      }),
      move({
        txnType: 'MISC_IN',
        qty: '3',
        reasonCodeId: reason.SP2ND,
        locationId: loc['PRT-SPAREPART_2ND']!,
        reference: 'BA-1',
      }),
    ]);
    expect(await valuation()).toEqual({ qty: 10, value: 1000 });
    expect(await f.number('select count(*)::text as n from finance.journal')).toBe('1');
    // Stok perusahaan dan customer di lokasi yang sama terpisah.
    await expect(f.post([move({ qty: '11' })])).rejects.toMatchObject(code('STOCK_INSUFFICIENT'));
    await f.expectReconciled();
  });
});

describe('transaksi balik', () => {
  it('memakai nilai asal; selisih rata-rata masuk akun selisih harga', async () => {
    const [first] = await f.receive('TINTA', '10', '100');
    await f.receive('TINTA', '10', '50');
    await f.post([move({ qty: '10' })]);
    // Tersisa 10 dengan nilai 750, sedangkan penerimaan pertama bernilai 1000.
    const [back] = await reverse(first!.id);
    expect(back!.value).toBe('750.00');
    expect(await lines()).toEqual([
      { code: 'GRIR', debit: 1000, credit: 0 },
      { code: 'PERSEDIAAN', debit: 0, credit: 750 },
      { code: 'SELISIH', debit: 0, credit: 250 },
    ]);
    expect(await valuation()).toEqual({ qty: 0, value: 0 });
    await f.expectReconciled();
  });

  it('nilai tidak pernah minus, dan tidak tersisa saat stok habis', async () => {
    const [cheap] = await f.receive('TINTA', '10', '50');
    await f.receive('TINTA', '10', '100');
    await f.post([move({ qty: '10' })]);
    expect((await reverse(cheap!.id))[0]!.value).toBe('750.00');
    expect(await valuation()).toEqual({ qty: 0, value: 0 });

    const [dear] = await f.receive('OLI', '10', '100');
    await f.receive('OLI', '100', '1');
    await f.post([move({ itemId: item.OLI!, qty: '50' })]);
    // Tersisa 60 dengan nilai 600, kurang dari nilai penerimaan yang dibalik.
    expect((await reverse(dear!.id))[0]!.value).toBe('600.00');
    expect(await valuation('OLI')).toEqual({ qty: 50, value: 0 });
    await f.expectReconciled();
  });

  it('boleh sebagian sampai habis, juga bila bersamaan, tanpa sisa pembulatan', async () => {
    // Nilai 10,00 dibagi tiga tidak habis.
    await f.receive('TINTA', '3', '3.3333');
    const [out] = await f.post([move({ qty: '3' })]);
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => reverse(out!.id, '1')),
    );
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(3);
    expect(await valuation()).toEqual({ qty: 3, value: 10 });
    await expect(reverse(out!.id)).rejects.toMatchObject(code('REVERSAL_EXCEEDS'));
    await f.expectReconciled();
  });

  it('menolak balikan atas transfer dan atas transaksi balik', async () => {
    await f.receive('TINTA', '10', '10');
    const [moved] = await f.post([
      move({ txnType: 'TRANSFER_OUT', to: { locationId: loc['PRT-FG']! } }),
    ]);
    await expect(reverse(moved!.id)).rejects.toMatchObject(code('NOT_REVERSIBLE'));
    const [out] = await f.post([move()]);
    const [back] = await reverse(out!.id);
    await expect(reverse(back!.id)).rejects.toMatchObject(code('NOT_REVERSIBLE'));
  });
});

describe('aturan gerakan stok', () => {
  it.each<[string, string, () => Partial<StockMove>]>([
    ['REQ-5.2 item jasa', 'ITEM_NOT_STOCKABLE', () => ({ itemId: item.JASA! })],
    ['qty nol', 'QTY_INVALID', () => ({ qty: '0' })],
    ['REQ-5.3 tanpa bin', 'BIN_REQUIRED', () => ({ locationId: loc.BIN! })],
    ['bin di lokasi tanpa bin', 'BIN_NOT_ALLOWED', () => ({ binId: f.other.bin })],
    ['REQ-5.3 tanpa lot', 'LOT_REQUIRED', () => ({ itemId: item.KERTAS! })],
    ['lot untuk item tanpa lot', 'LOT_NOT_ALLOWED', () => ({ txnType: 'RECEIPT', lotNo: 'X' })],
    ['REQ-5.4 tanpa alasan', 'REASON_INVALID', () => ({ txnType: 'MISC_OUT' })],
    [
      'REQ-5.4 arah alasan salah',
      'REASON_INVALID',
      () => ({ txnType: 'MISC_OUT', reasonCodeId: reason.BEG }),
    ],
    ['alasan di transaksi lain', 'REASON_NOT_ALLOWED', () => ({ reasonCodeId: reason.ADJ })],
    [
      'REQ-5.6 tanpa customer',
      'OWNER_MISMATCH',
      () => ({ txnType: 'MISC_IN', reasonCodeId: reason.TOLLIN, reference: 'SJ' }),
    ],
    [
      'REQ-5.6 tanpa surat jalan',
      'REFERENCE_REQUIRED',
      () => ({
        txnType: 'MISC_IN',
        reasonCodeId: reason.TOLLIN,
        ownerCustomerId: f.other.customer,
      }),
    ],
    [
      'alasan perusahaan untuk stok customer',
      'OWNER_MISMATCH',
      () => ({
        txnType: 'MISC_OUT',
        reasonCodeId: reason.ADJ,
        ownerCustomerId: f.other.customer,
      }),
    ],
    ['REQ-5.7 stok customer', 'CUSTOMER_STOCK', () => ({ ownerCustomerId: f.other.customer })],
    [
      'barang bernilai nol di lokasi biasa',
      'VALUE_LOCATION_MISMATCH',
      () => ({ txnType: 'MISC_IN', reasonCodeId: reason.AVAL, reference: 'BA' }),
    ],
    [
      'barang bernilai di lokasi aval',
      'VALUE_LOCATION_MISMATCH',
      () => ({
        txnType: 'MISC_IN',
        reasonCodeId: reason.BEG,
        locationId: loc['PRT-AVAL']!,
        unitCost: '1',
      }),
    ],
    [
      'transfer ke lokasi tanpa nilai',
      'VALUE_BOUNDARY',
      () => ({ txnType: 'TRANSFER_OUT', to: { locationId: loc['PRT-WASTE']! } }),
    ],
    [
      'transfer ke tempat yang sama',
      'SAME_PLACE',
      () => ({ txnType: 'TRANSFER_OUT', to: { locationId: loc['PRT-RM']! } }),
    ],
  ])('%s ditolak', async (_, expected, changes) => {
    await expect(f.post([move(changes())])).rejects.toMatchObject(code(expected));
    expect(await f.number('select count(*)::text as n from inventory.stock_ledger')).toBe('0');
  });

  it('tanggal tidak boleh di masa depan atau di periode tertutup', async () => {
    const receipt = [move({ txnType: 'RECEIPT', unitCost: '1' })];
    await expect(f.post(receipt, users.gudang, `${YEAR + 2}-01-01`)).rejects.toMatchObject(
      code('DATE_IN_FUTURE'),
    );
    await f.query(
      `update finance.fiscal_period set status = 'CLOSED' where month = '${YEAR}-03-01'`,
    );
    await expect(f.post(receipt)).rejects.toMatchObject(code('PERIOD_CLOSED'));
    expect(await f.onHand('TINTA', 'PRT-RM')).toBe('0');
  });
});

describe('lot', () => {
  const paper = (changes: Partial<StockMove> = {}) => move({ itemId: item.KERTAS!, ...changes });
  const receiveLot = () => f.receive('KERTAS', '10', '100', { lotNo: 'L1' });
  const lots = async (as = users.qc) => (await f.http(as, 'get', 'lots').expect(200)).body.items;
  const setStatus = async (status: string, as = users.qc) => {
    const [{ id, version }] = await lots();
    return f.http(as, 'post', `lots/${id}/status`, { version, status, note: 'Hasil uji' });
  };

  it('REQ-4.18, 5.8, 5.9: lot baru karantina, baru bisa dipakai setelah lolos QC', async () => {
    const lotId = (await receiveLot())[0]!.lotId!;
    expect(await lots()).toMatchObject([{ lotNo: 'L1', qualityStatus: 'QUARANTINE' }]);
    await expect(f.post([paper({ lotId })])).rejects.toMatchObject(code('LOT_NOT_RELEASED'));
    const transfer = (to: string) =>
      f.post([paper({ lotId, txnType: 'TRANSFER_OUT', to: { locationId: loc[to]! } })]);
    await expect(transfer('PRT-WIP_STAGING')).rejects.toMatchObject(code('LOT_NOT_RELEASED'));
    await expect(transfer('PRT-HOLD')).resolves.toBeDefined();

    expect((await setStatus('PASS')).status).toBe(204);
    expect((await setStatus('PASS')).body.code).toBe('STATUS_UNCHANGED');
    await expect(transfer('PRT-WIP_STAGING')).resolves.toBeDefined();
    await expect(f.post([paper({ lotId })])).resolves.toBeDefined();
    const { body } = await f.http(users.qc, 'get', `lots/${lotId}`).expect(200);
    expect(body).toMatchObject({
      qtyOnHand: '9',
      history: [
        { oldStatus: 'QUARANTINE', newStatus: 'PASS', note: 'Hasil uji', changedBy: 'qcuser' },
      ],
    });
    await expect(receiveLot()).rejects.toMatchObject(code('LOT_ALREADY_INSPECTED'));
  });

  it('lot yang ditolak QC hanya bisa dikeluarkan dengan alasan', async () => {
    const lotId = (await receiveLot())[0]!.lotId!;
    const scrap = () =>
      f.post([paper({ lotId, txnType: 'MISC_OUT', reasonCodeId: reason.MUSNAH })]);
    await expect(scrap()).rejects.toMatchObject(code('LOT_NOT_RELEASED'));
    await setStatus('REJECT');
    await expect(scrap()).resolves.toBeDefined();
    await expect(f.post([paper({ lotId })])).rejects.toMatchObject(code('LOT_NOT_RELEASED'));
  });

  it('nomor lot unik per item, juga bila diterima bersamaan', async () => {
    await Promise.all(Array.from({ length: 5 }, receiveLot));
    expect(await lots()).toMatchObject([{ qtyOnHand: '50' }]);
  });

  it('QC hanya mengubah lot di BU tugasnya, dan gudang tidak bisa', async () => {
    await receiveLot();
    const other = await f.user('qc-lem', ['QC_SUPERVISOR'], ['LEM']);
    expect((await f.http(other, 'get', 'lots')).body.total).toBe(0);
    expect((await setStatus('PASS', other)).body.code).toBe('BU_FORBIDDEN');
    expect((await setStatus('PASS', users.gudang)).status).toBe(403);
  });
});

describe('barang masuk dan keluar lain-lain', () => {
  const body = (changes = {}) => ({
    txnType: 'MISC_IN',
    txnDate: DAY,
    itemId: item.TINTA,
    qty: '10',
    locationId: loc['PRT-RM'],
    binId: null,
    lotId: null,
    lotNo: null,
    ownerCustomerId: null,
    reasonCodeId: reason.BEG,
    unitCost: '100',
    departmentId: null,
    reference: null,
    ...changes,
  });
  const create = (changes = {}, as = users.gudang, key?: string) =>
    f.http(as, 'post', 'stock-transactions', body(changes), key);
  const transactions = async (as = users.gudang, query = '') =>
    (await f.http(as, 'get', `stock-transactions${query}`).expect(200)).body.items;

  it('tercatat sekali walau dikirim ulang, dan nilainya hanya untuk yang berhak', async () => {
    const key = crypto.randomUUID();
    const first = await create({}, users.gudang, key).expect(201);
    expect((await create({}, users.gudang, key)).body).toEqual(first.body);
    expect(first.body.txnNo).toBe(`TX-PRT-${YEAR}-0001`);
    expect(await transactions()).toMatchObject([
      { txnNo: first.body.txnNo, qty: '10', value: null, reversible: true },
    ]);
    expect(await transactions(users.fina)).toMatchObject([{ value: '1000.00', reversible: false }]);
    expect(await transactions(users.gudangEng)).toEqual([]);
    expect(await transactions(users.gudang, '?type=MISC_OUT')).toEqual([]);
    const { body: balances } = await f.http(users.gudang, 'get', 'stock-balances?search=tinta');
    expect(balances).toMatchObject({ total: 1, items: [{ qtyOnHand: '10', owner: null }] });
  });

  it('menolak BU lain dan isian yang tidak sah', async () => {
    expect((await create({}, users.gudangEng)).body.code).toBe('BU_FORBIDDEN');
    for (const wrong of [
      { qty: '0' },
      { qty: '-1' },
      { txnDate: '2025-02-30' },
      { txnType: 'ISSUE' },
    ]) {
      await create(wrong).expect(400);
    }
  });

  it('bisa dibalik sekali oleh gudang; transaksi dokumen lain tidak', async () => {
    const { body: created } = await create().expect(201);
    const undo = (id: string, as = users.gudang) =>
      f.http(as, 'post', `stock-transactions/${id}/reverse`, { reason: 'Salah input' });
    expect((await undo(created.id, users.gudangEng)).body.code).toBe('BU_FORBIDDEN');
    await undo(created.id).expect(201);
    expect((await undo(created.id)).body.code).toBe('REVERSAL_EXCEEDS');
    expect(await f.onHand('TINTA', 'PRT-RM')).toBe('0');
    const [receipt] = await f.receive('TINTA', '1', '1');
    expect((await undo(receipt!.id)).body.code).toBe('NOT_REVERSIBLE');
    await f.expectReconciled();
  });

  it('dua barang keluar bersamaan tidak membuat saldo minus', async () => {
    await create().expect(201);
    const out = { txnType: 'MISC_OUT', reasonCodeId: reason.ADJ, qty: '6', unitCost: null };
    const results = await Promise.all([create(out), create(out)]);
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
  });
});

describe('master yang masih menyimpan stok', () => {
  it('tidak bisa dinonaktifkan atau diubah aturannya', async () => {
    await f.receive('TINTA', '1', '10');
    const master = await f.user('mira', ['MASTER_DATA'], ['PRT', 'LEM', 'ENG']);
    const off = { version: 1, active: false };
    const rejected = async (path: string, body: object, as = master) =>
      expect((await f.http(as, 'put', path, body)).body.code);
    (await rejected(`items/${item.TINTA}/active`, off)).toBe('STILL_IN_USE');
    (await rejected(`locations/${loc['PRT-RM']}/active`, off)).toBe('STILL_IN_USE');
    const location = { version: 1, name: 'X', ioCode: null, binControl: false };
    (await rejected(`locations/${loc['PRT-RM']}`, { ...location, type: 'AVAL' })).toBe(
      'STILL_IN_USE',
    );
    const itemBody = {
      version: 1,
      name: 'X',
      minStock: '0',
      erpItemCode: null,
      costClass: 'UNM',
      stockable: true,
    };
    (await rejected(`items/${item.TINTA}`, { ...itemBody, lotControl: true })).toBe('STILL_IN_USE');
    await f
      .http(master, 'put', `items/${item.TINTA}`, { ...itemBody, lotControl: false })
      .expect(204);
    await f.http(master, 'put', `items/${item.OLI}/active`, off).expect(204);
  });

  it('akun persediaannya tidak bisa dipindah selama masih bernilai', async () => {
    await f.receive('TINTA', '1', '10');
    const rule = (itemCategoryId: string | undefined) =>
      f.http(users.fina, 'post', 'posting-rules', {
        purpose: 'INVENTORY',
        reasonCodeId: null,
        itemCategoryId,
        businessUnitId: null,
        accountId: f.account.WIP,
      });
    expect((await rule(f.other.plain)).body.code).toBe('INVENTORY_ACCOUNT_IN_USE');
    await rule(f.other.inspected).expect(204);
  });
});
