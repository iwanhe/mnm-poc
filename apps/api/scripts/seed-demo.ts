import { existsSync } from 'node:fs';
import { Client } from 'pg';
import { databaseUrls } from '../src/platform/config/database-urls.ts';
import { organizationId } from '../src/platform/config/organization-id.ts';

if (existsSync('.env')) process.loadEnvFile('.env');

/** Data dummy dari FRS bagian 4.2 s.d. 4.5. Aman dijalankan ulang; data yang sudah ada dibiarkan. */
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
  ['PRT-WIP', 'Staging produksi Printing', 'WH-PRINT', 'WIP_STAGING', null, false],
  ['PRT-FG', 'Barang jadi Printing', 'WH-PRINT', 'FG', null, false],
  ['PRT-WASTE', 'Waste Printing', 'WH-PRINT', 'WASTE', null, false],
  ['PRT-AVAL', 'Aval Printing', 'WH-PRINT', 'AVAL', null, false],
  ['PRT-RND', 'Trial RND Printing', 'WH-PRINT', 'TRIAL_RND', null, false],
  ['ENG-RM', 'Material Engineering', 'WH-ENG', 'RM', null, false],
  ['ENG-SP', 'Sparepart Engineering', 'WH-ENG', 'SPAREPART', null, false],
  ['LEM-RM', 'Bahan baku Lem', 'WH-LEM', 'RM', null, false],
  ['LEM-FG', 'Barang jadi Lem', 'WH-LEM', 'FG', null, false],
];
const BINS = [
  ['PRT-RM-A01', 'PRT-RM'],
  ['PRT-RM-A02', 'PRT-RM'],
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
