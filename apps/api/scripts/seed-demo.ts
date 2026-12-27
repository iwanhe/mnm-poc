import { existsSync } from 'node:fs';
import { Client } from 'pg';
import { databaseUrls } from '../src/platform/config/database-urls.ts';
import { organizationId } from '../src/platform/config/organization-id.ts';

if (existsSync('.env')) process.loadEnvFile('.env');

/** Data dummy dari FRS bagian 4.2 s.d. 4.15. Aman dijalankan ulang; data yang sudah ada dibiarkan. */
const DEPARTMENTS = [
  ['PRT-PROD', 'Produksi Printing', 'PRT'],
  ['ENG-WORKSHOP', 'Workshop Engineering', 'ENG'],
  ['LEM-PROD', 'Produksi Lem', 'LEM'],
  ['UMUM', 'Umum', null],
];
const WAREHOUSES = [
  ['WH-PRINT', 'Gudang Printing', 'PRT', 'Jalan Contoh No. 1'],
  ['WH-ENG', 'Gudang Engineering', 'ENG', 'Jalan Contoh No. 2'],
  ['WH-LEM', 'Gudang Lem', 'LEM', 'Jalan Contoh No. 1'],
];
const LOCATIONS = [
  ['PRT-RM', 'Bahan baku Printing', 'WH-PRINT', 'RM', '321', true],
  ['PRT-WIP', 'Staging produksi Printing', 'WH-PRINT', 'WIP_STAGING', '331', false],
  ['LEM-WIP', 'Staging produksi Lem', 'WH-LEM', 'WIP_STAGING', '341', false],
  ['PRT-FG', 'Barang jadi Printing', 'WH-PRINT', 'FG', null, false],
  ['PRT-WASTE', 'Waste Printing', 'WH-PRINT', 'WASTE', null, false],
  ['PRT-AVAL', 'Aval Printing', 'WH-PRINT', 'AVAL', null, false],
  ['PRT-RND', 'Trial RND Printing', 'WH-PRINT', 'TRIAL_RND', null, false],
  ['ENG-RM', 'Material Engineering', 'WH-ENG', 'RM', null, false],
  ['ENG-SP', 'Sparepart Engineering', 'WH-ENG', 'SPAREPART', null, false],
  ['LEM-RM', 'Bahan baku Lem', 'WH-LEM', 'RM', null, false],
  ['LEM-FG', 'Barang jadi Lem', 'WH-LEM', 'FG', null, false],
  ['PRT-JALAN', 'Dalam perjalanan dari Printing', 'WH-PRINT', 'IN_TRANSIT', null, false],
  ['ENG-JALAN', 'Dalam perjalanan dari Engineering', 'WH-ENG', 'IN_TRANSIT', null, false],
  ['LEM-JALAN', 'Dalam perjalanan dari Lem', 'WH-LEM', 'IN_TRANSIT', null, false],
  ['PRT-SP2', 'Sparepart bekas Printing', 'WH-PRINT', 'SPAREPART_2ND', null, false],
  ['PRT-VENDOR', 'Barang Printing di vendor', 'WH-PRINT', 'SUBCON', null, false],
  ['PRT-PINJAM', 'Dipinjam departemen Printing', 'WH-PRINT', 'DEPT_LOAN', null, false],
  ['ENG-PINJAM', 'Dipinjam departemen Engineering', 'WH-ENG', 'DEPT_LOAN', null, false],
  ['LEM-PINJAM', 'Dipinjam departemen Lem', 'WH-LEM', 'DEPT_LOAN', null, false],
  ['PRT-HOLD', 'Penahanan Printing', 'WH-PRINT', 'HOLD', null, false],
  ['ENG-HOLD', 'Penahanan Engineering', 'WH-ENG', 'HOLD', null, false],
  ['LEM-HOLD', 'Penahanan Lem', 'WH-LEM', 'HOLD', null, false],
];
const BINS = [
  ['PRT-RM-A01', 'PRT-RM'],
  ['PRT-RM-A02', 'PRT-RM'],
];
const UOMS = [
  ['KG', 'Kilogram'],
  ['MTR', 'Meter'],
  ['RIM', 'Rim'],
  ['LBR', 'Lembar'],
  ['PCS', 'Pieces'],
  ['LTR', 'Liter'],
];
const CONVERSIONS = [['RIM', 'LBR', '500']];
const ITEM_TYPES = [
  ['RM', 'Raw Material', true, true],
  ['PM', 'Packaging', true, false],
  ['WP', 'WIP', true, false],
  ['FG', 'Finished Goods', true, true],
  ['BP', 'By-product', true, false],
  ['JS', 'Jasa', false, false],
  ['SU', 'Supporting', true, false],
];
const ITEM_CATEGORIES = [
  ['RM', 'HVS', 'Kertas HVS', 'QUARANTINE'],
  ['RM', 'TNT', 'Tinta', 'QUARANTINE'],
  ['PM', 'KRT', 'Karton', 'PASS'],
  ['FG', 'KMS', 'Kemasan cetak', 'QUARANTINE'],
  ['BP', 'AVL', 'Aval', 'PASS'],
  ['WP', 'LBC', 'Lembar cetak', 'PASS'],
  ['RM', 'TPG', 'Bahan lem', 'PASS'],
  ['FG', 'LEM', 'Lem', 'QUARANTINE'],
  ['SU', 'SPR', 'Sparepart', 'PASS'],
  ['JS', 'LAM', 'Jasa finishing', 'PASS'],
];
const MATERIAL_GROUPS = [
  ['HVS', 'PAPER'],
  ['TNT', 'INK'],
];
const WORK_CENTERS = [
  ['CETAK-1', 'Mesin cetak offset', 'PRT'],
  ['POTONG-1', 'Mesin potong', 'PRT'],
  ['LAS-1', 'Bengkel las', 'ENG'],
  ['BUBUT-1', 'Mesin bubut', 'ENG'],
  ['CAMPUR-1', 'Tangki pencampur lem', 'LEM'],
];
const REASON_CODES = [
  ['BEG', 'Saldo awal', 'IN', false, false],
  ['TOLLIN', 'Material titipan customer', 'IN', true, true],
  ['TOLLOUT', 'Material titipan dikembalikan', 'OUT', true, true],
  ['AVAL', 'Penerimaan aval', 'IN', true, false],
  ['WASTE', 'Waste hasil produksi', 'IN', true, false],
  ['SP2ND', 'Sparepart bekas diterima kembali', 'IN', true, false],
  ['SUSUT_OPS', 'Susut atau rusak sebelum produksi', 'OUT', false, false],
  ['MUSNAH', 'Pemusnahan', 'OUT', false, false],
  ['ADJ', 'Penyesuaian', 'BOTH', false, false],
];
const CURRENCIES = [
  ['IDR', 'Rupiah'],
  ['USD', 'Dolar Amerika Serikat'],
];
const PAYMENT_TERMS = [
  ['TUNAI', 'Tunai', 0],
  ['NET30', '30 hari', 30],
  ['NET60', '60 hari', 60],
];
const VENDORS = [
  ['V-KERTAS', 'Vendor Kertas Contoh', 'GOODS', 'Kudus', 'NET30'],
  ['V-BUBUT', 'Bengkel Bubut Contoh', 'SUBCON', 'Semarang', 'TUNAI'],
];
const CUSTOMERS = [
  ['C-00001', 'Customer Kemasan Contoh', 'Kudus', 'NET30'],
  ['C-00002', 'Customer Mesin Contoh', 'Semarang', 'NET60'],
];
// Nomor urut 1 di setiap kategori.
const ITEMS = [
  ['RM', 'HVS', 'Kertas HVS 80 gsm A3', 'RIM'],
  ['RM', 'TNT', 'Tinta cetak hitam', 'KG'],
  ['SU', 'SPR', 'Bearing 6204', 'PCS'],
  ['BP', 'AVL', 'Aval kertas', 'KG'],
  ['FG', 'KMS', 'Kemasan karton contoh', 'PCS'],
  ['WP', 'LBC', 'Lembar cetak kemasan contoh', 'LBR'],
  ['RM', 'TPG', 'Tepung tapioka', 'KG'],
  ['FG', 'LEM', 'Lem kertas contoh', 'KG'],
  ['JS', 'LAM', 'Jasa laminasi', 'PCS'],
];
// Akun dan aturan posting sementara, sampai versi resmi dari Finance tersedia.
const ACCOUNTS = [
  ['1-1310', 'Persediaan bahan (dummy)', 'ASSET'],
  ['1-1320', 'Persediaan barang jadi (dummy)', 'ASSET'],
  ['1-1330', 'Persediaan sparepart (dummy)', 'ASSET'],
  ['1-1390', 'Barang dalam proses (dummy)', 'ASSET'],
  ['1-1290', 'Piutang belum ditagih (dummy)', 'ASSET'],
  ['4-1000', 'Pendapatan penjualan (dummy)', 'REVENUE'],
  ['4-9000', 'Retur dan potongan penjualan (dummy)', 'REVENUE'],
  ['5-0100', 'Harga pokok penjualan (dummy)', 'EXPENSE'],
  ['5-0200', 'Biaya proyek (dummy)', 'EXPENSE'],
  ['2-1190', 'Penerimaan belum ditagih (dummy)', 'LIABILITY'],
  ['2-1100', 'Utang usaha (dummy)', 'LIABILITY'],
  ['2-1310', 'Utang PPh dipotong (dummy)', 'LIABILITY'],
  ['1-1410', 'PPN masukan (dummy)', 'ASSET'],
  ['1-1420', 'Uang muka vendor (dummy)', 'ASSET'],
  ['1-1210', 'Piutang usaha (dummy)', 'ASSET'],
  ['1-1220', 'Piutang retensi (dummy)', 'ASSET'],
  ['1-1280', 'Aset dan liabilitas kontrak (dummy)', 'ASSET'],
  ['2-1320', 'PPN keluaran (dummy)', 'LIABILITY'],
  ['2-1200', 'Uang muka customer (dummy)', 'LIABILITY'],
  ['1-1430', 'PPh dibayar di muka (dummy)', 'ASSET'],
  ['1-1110', 'Bank operasional (dummy)', 'ASSET'],
  ['1-1120', 'Kas kecil (dummy)', 'ASSET'],
  ['6-1000', 'Beban umum dan administrasi (dummy)', 'EXPENSE'],
  ['3-9000', 'Saldo awal persediaan (dummy)', 'EQUITY'],
  ['5-1000', 'Pemakaian bahan (dummy)', 'EXPENSE'],
  ['5-2000', 'Pemakaian sparepart (dummy)', 'EXPENSE'],
  ['5-9100', 'Biaya mesin diserap (dummy)', 'EXPENSE'],
  ['5-9200', 'Biaya tenaga kerja diserap (dummy)', 'EXPENSE'],
  ['5-9300', 'Overhead diserap (dummy)', 'EXPENSE'],
  ['6-9000', 'Selisih dan susut persediaan (dummy)', 'EXPENSE'],
  ['5-3100', 'Penyusutan dan perawatan mesin (dummy)', 'EXPENSE'],
  ['5-3200', 'Gaji produksi (dummy)', 'EXPENSE'],
  ['5-3300', 'Listrik dan overhead pabrik (dummy)', 'EXPENSE'],
  ['5-0300', 'Rugi proyek yang dicadangkan (dummy)', 'EXPENSE'],
  ['2-1300', 'Cadangan rugi proyek (dummy)', 'LIABILITY'],
  ['3-2000', 'Saldo laba (dummy)', 'EQUITY'],
];
/** Akun beban yang dibagi ke Job dan proyek tiap akhir bulan. */
const COST_POOLS = [
  ['5-3100', 'MACHINE'],
  ['5-3200', 'LABOUR'],
  ['5-3300', 'OVERHEAD'],
];
const POSTING_RULES = [
  ['INVENTORY', null, null, '1-1310'],
  ['INVENTORY', null, 'KMS', '1-1320'],
  ['INVENTORY', null, 'LEM', '1-1320'],
  ['INVENTORY', null, 'LBC', '1-1320'],
  ['INVENTORY', null, 'SPR', '1-1330'],
  ['RECEIPT', null, null, '2-1190'],
  ['WIP', null, null, '1-1390'],
  ['COGS', null, null, '5-0100'],
  ['PROJECT_COST', null, null, '5-0200'],
  ['REVENUE', null, null, '4-1000'],
  ['UNBILLED', null, null, '1-1290'],
  ['MACHINE_ABSORBED', null, null, '5-9100'],
  ['LABOUR_ABSORBED', null, null, '5-9200'],
  ['OVERHEAD_ABSORBED', null, null, '5-9300'],
  ['ISSUE', null, null, '5-1000'],
  ['ISSUE', null, 'SPR', '5-2000'],
  ['MISC_IN', null, null, '6-9000'],
  ['MISC_IN', 'BEG', null, '3-9000'],
  ['MISC_OUT', null, null, '6-9000'],
  ['COUNT_ADJ_IN', null, null, '6-9000'],
  ['COUNT_ADJ_OUT', null, null, '6-9000'],
  ['COST_VARIANCE', null, null, '6-9000'],
  ['PAYABLE', null, null, '2-1100'],
  ['VENDOR_ADVANCE', null, null, '1-1420'],
  ['RECEIVABLE', null, null, '1-1210'],
  ['RETENTION', null, null, '1-1220'],
  ['CONTRACT_BALANCE', null, null, '1-1280'],
  ['CUSTOMER_ADVANCE', null, null, '2-1200'],
  ['SALES_RETURN', null, null, '4-9000'],
  ['PROJECT_LOSS', null, null, '5-0300'],
  ['LOSS_PROVISION', null, null, '2-1300'],
  ['RETAINED_EARNINGS', null, null, '3-2000'],
];

if (process.env.NODE_ENV === 'production') {
  console.error('Data dummy tidak boleh diisi di produksi.');
  process.exit(1);
}

const client = new Client({ connectionString: databaseUrls(process.env).migration });
await client.connect();
try {
  await client.query('begin');
  await client.query(`select set_config('app.organization_id', $1, true)`, [
    organizationId(process.env),
  ]);
  const { rows } = await client.query('select code from core.business_unit');
  if (!['PRT', 'ENG', 'LEM'].every((code) => rows.some((row) => row.code === code))) {
    throw new Error('Business Unit belum ada. Jalankan create-admin lebih dulu.');
  }
  await insert(
    DEPARTMENTS,
    `insert into mdm.department (organization_id, code, name, business_unit_id)
     select core.current_organization_id(), $1, $2,
            (select id from core.business_unit where code = $3)
     on conflict (organization_id, code) do nothing`,
  );
  await insert(
    WAREHOUSES,
    `insert into mdm.warehouse (organization_id, code, name, business_unit_id, address)
     select organization_id, $1, $2, id, $4 from core.business_unit where code = $3
     on conflict (organization_id, code) do nothing`,
  );
  await insert(
    LOCATIONS,
    `insert into mdm.location
       (organization_id, code, name, warehouse_id, type, io_code, bin_control)
     select organization_id, $1, $2, id, $4, $5, $6 from mdm.warehouse where code = $3
     on conflict (organization_id, code) do nothing`,
  );
  await insert(
    BINS,
    `insert into mdm.bin (organization_id, code, location_id)
     select organization_id, $1, id from mdm.location where code = $2 and bin_control
     on conflict (organization_id, code) do nothing`,
  );
  const organization = 'core.current_organization_id()';
  await insert(
    UOMS,
    `insert into mdm.uom (organization_id, code, name) values (${organization}, $1, $2)
     on conflict (organization_id, code) do nothing`,
  );
  await insert(
    CONVERSIONS,
    `insert into mdm.uom_conversion (organization_id, from_uom_id, to_uom_id, factor)
     select a.organization_id, a.id, b.id, $3
       from mdm.uom a join mdm.uom b on b.code = $2 where a.code = $1
     on conflict do nothing`,
  );
  await insert(
    ITEM_TYPES,
    `insert into mdm.item_type (organization_id, code, name, stockable, lot_control)
     values (${organization}, $1, $2, $3, $4) on conflict (organization_id, code) do nothing`,
  );
  await insert(
    ITEM_CATEGORIES,
    `insert into mdm.item_category (organization_id, item_type_id, code, name, default_lot_status)
     select organization_id, id, $2, $3, $4 from mdm.item_type where code = $1
     on conflict (organization_id, item_type_id, code) do nothing`,
  );
  await insert(
    MATERIAL_GROUPS,
    `update mdm.item_category set material_group = $2 where code = $1 and material_group = 'OTHER'`,
  );
  await insert(
    WORK_CENTERS,
    `insert into production.work_center (organization_id, code, name, business_unit_id)
     select organization_id, $1, $2, id from core.business_unit where code = $3
     on conflict (organization_id, code) do nothing`,
  );
  await insert(
    REASON_CODES,
    `insert into mdm.reason_code
       (organization_id, code, name, direction, zero_value, customer_owned)
     values (${organization}, $1, $2, $3, $4, $5) on conflict (organization_id, code) do nothing`,
  );
  await insert(
    CURRENCIES,
    `insert into mdm.currency (organization_id, code, name) values (${organization}, $1, $2)
     on conflict (organization_id, code) do nothing`,
  );
  await insert(
    PAYMENT_TERMS,
    `insert into mdm.payment_term (organization_id, code, name, days)
     values (${organization}, $1, $2, $3) on conflict (organization_id, code) do nothing`,
  );
  await insert(
    VENDORS,
    `insert into mdm.vendor (organization_id, code, name, type, city, payment_term_id)
     select organization_id, $1, $2, $3, $4, id from mdm.payment_term where code = $5
     on conflict (organization_id, code) do nothing`,
  );
  await insert(
    CUSTOMERS,
    `insert into mdm.customer (organization_id, code, name, city, payment_term_id)
     select organization_id, $1, $2, $3, id from mdm.payment_term where code = $4
     on conflict (organization_id, code) do nothing`,
  );
  await insert(
    ITEMS,
    `with category as (
       select c.organization_id, c.id, t.code || '.' || c.code as prefix, c.cost_class,
              t.stockable, t.lot_control
         from mdm.item_category c join mdm.item_type t on t.id = c.item_type_id
        where t.code = $1 and c.code = $2
     ), started as (
       insert into mdm.item_sequence (organization_id, item_category_id, last_no)
       select organization_id, id, 1 from category on conflict do nothing
       returning item_category_id
     )
     insert into mdm.item (organization_id, code, name, item_category_id, uom_id, stockable,
                           lot_control, cost_class)
     select c.organization_id, c.prefix || '.0000000001', $3, c.id, u.id, c.stockable,
            c.lot_control, c.cost_class
       from category c join started s on s.item_category_id = c.id join mdm.uom u on u.code = $4`,
  );
  await insert(
    ACCOUNTS,
    `insert into finance.account (organization_id, code, name, type)
     values (${organization}, $1, $2, $3) on conflict (organization_id, code) do nothing`,
  );
  await insert(
    COST_POOLS,
    `update finance.account set cost_pool = $2 where code = $1 and cost_pool is null`,
  );
  await insert(
    POSTING_RULES,
    `insert into finance.posting_rule
       (organization_id, purpose, reason_code_id, item_category_id, account_id)
     select organization_id, $1, (select id from mdm.reason_code where code = $2),
            (select id from mdm.item_category where code = $3), id
       from finance.account where code = $4
     on conflict do nothing`,
  );
  // Tahun ini, supaya transaksi percobaan langsung bisa dijurnal.
  await client.query(
    `insert into finance.fiscal_period (organization_id, month)
     select ${organization}, make_date(extract(year from now() at time zone 'Asia/Jakarta')::int, m, 1)
       from generate_series(1, 12) m
      where not exists (select 1 from finance.fiscal_period)`,
  );
  await client.query('commit');
  console.log('Data dummy sudah diisi.');
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await client.end();
}

async function insert(rows: unknown[][], statement: string): Promise<void> {
  for (const row of rows) await client.query(statement, row);
}
