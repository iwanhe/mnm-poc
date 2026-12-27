import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RoleCode } from '../src/platform/auth/roles.js';
import { loadConfig } from '../src/platform/config/app-config.js';
import { startTestApp, WEB_ORIGIN } from './support/test-app.ts';
import { createTestDatabase } from './support/test-database.ts';
import { createSignedInUser, type SignedInUser } from './support/test-users.ts';

const { organizationId } = loadConfig({});

let admin: Client;
let app: INestApplication<Server>;
let master: SignedInUser;

const user = (username: string, roles: RoleCode[]) =>
  createSignedInUser(admin, organizationId, { username, roles });

beforeAll(async () => {
  const urls = await createTestDatabase();
  admin = new Client({ connectionString: urls.admin });
  await admin.connect();
  await admin.query(`insert into core.organization (id, code, name) values ($1, 'MNM', 'Uji')`, [
    organizationId,
  ]);
  app = await startTestApp(urls.app);
});

afterAll(async () => {
  await app?.close();
  await admin?.end();
});

beforeEach(async () => {
  await admin.query(
    `truncate audit.event, core.app_user, mdm.uom, mdm.item_type, mdm.reason_code, mdm.currency,
              mdm.payment_term cascade`,
  );
  master = await user('master', ['MASTER_DATA']);
});

const http = (method: 'get' | 'post' | 'put', path: string, body?: object, as = master) =>
  request(app.getHttpServer())
    [method](`/api/v1/${path}`)
    .set('Origin', WEB_ORIGIN)
    .set('Cookie', as.cookie)
    .send(body);
const list = async (path: string, as = master) =>
  (await http('get', path, undefined, as).expect(200)).body.items;
/** Membuat data lewat API, lalu mengembalikan barisnya dari daftar. */
async function create(resource: string, body: { code: string; [field: string]: unknown }) {
  await http('post', resource, body).expect(204);
  return (await list(`${resource}?search=${body.code}`))[0];
}
const setActive = (resource: string, row: { id: string; version: number }, active: boolean) =>
  http('put', `${resource}/${row.id}/active`, { version: row.version, active });

describe('Satuan dan konversi', () => {
  let rim: { id: string; version: number };
  let lembar: { id: string; version: number };

  beforeEach(async () => {
    rim = await create('uoms', { code: 'rim', name: 'Rim' });
    lembar = await create('uoms', { code: 'LBR', name: 'Lembar' });
  });
  const convert = (factor: unknown, from = rim, to = lembar) =>
    http('post', 'uom-conversions', { fromUomId: from.id, toUomId: to.id, factor });

  it('REQ-4.6: faktor harus lebih dari nol, juga di database, dan tersimpan persis', async () => {
    for (const factor of ['0', '0.00000000', '-1', '1,5', '1e3', 'abc', '', 500, '0.123456789']) {
      await convert(factor).expect(400);
    }
    await convert('0.12345678').expect(204);
    const [row] = await list('uom-conversions');
    expect(row).toMatchObject({
      fromUom: { code: 'RIM' },
      toUom: { code: 'LBR' },
      factor: '0.12345678',
    });
    await http('put', `uom-conversions/${row.id}`, { factor: '500', version: 1 }).expect(204);
    expect(await list('uom-conversions?search=lembar')).toMatchObject([{ factor: '500' }]);
    await expect(admin.query('update mdm.uom_conversion set factor = 0')).rejects.toThrow(
      'uom_conversion_factor_ck',
    );
  });

  it('satu konversi per pasangan satuan, ke arah mana pun, juga bila bersamaan', async () => {
    expect((await convert('1', rim, rim).expect(400)).body.code).toBe('SAME_UOM');
    const responses = await Promise.all([
      convert('500'),
      convert('500'),
      convert('0.002', lembar, rim),
      convert('0.002', lembar, rim),
    ]);
    expect(responses.map(({ status }) => status).sort()).toEqual([204, 409, 409, 409]);
    expect((await convert('0.002', lembar, rim)).body.code).toBe('CONVERSION_EXISTS');
  });

  it('satuan yang dipakai konversi aktif tidak bisa dinonaktifkan', async () => {
    await convert('500').expect(204);
    for (const uom of [rim, lembar]) await setActive('uoms', uom, false).expect(409);
    const [conversion] = await list('uom-conversions');
    await setActive('uom-conversions', conversion, false).expect(204);
    await setActive('uoms', lembar, false).expect(204);
    const again = await setActive('uom-conversions', { ...conversion, version: 2 }, true);
    expect(again.body.code).toBe('PARENT_INACTIVE');
    expect(await list('uom-conversions?active=true')).toEqual([]);
  });
});

describe('Tipe dan kategori item', () => {
  const type = (code: string) =>
    create('item-types', { code, name: `Tipe ${code}`, stockable: true, lotControl: false });
  const category = (itemTypeId: string, fields = {}) =>
    http('post', 'item-categories', {
      code: 'HVS',
      name: 'Kertas HVS',
      itemTypeId,
      defaultLotStatus: 'PASS',
      costClass: 'UNM',
      overReceiptPct: '0',
      materialGroup: 'OTHER',
      ...fields,
    });

  it('REQ-4.7: setiap kategori menyimpan status lot default QUARANTINE atau PASS', async () => {
    const { id } = await type('RM');
    await category(id, { defaultLotStatus: 'HOLD' }).expect(400);
    await category(id, { defaultLotStatus: undefined }).expect(400);
    await category(id, { defaultLotStatus: 'QUARANTINE' }).expect(204);
    for (const overReceiptPct of ['-1', '100.01', '2.555', '']) {
      expect((await category(id, { code: 'TNT', overReceiptPct })).status).toBe(400);
    }
    expect(await list('item-categories')).toMatchObject([
      { code: 'HVS', itemType: { code: 'RM' }, defaultLotStatus: 'QUARANTINE', costClass: 'UNM' },
    ]);
  });

  it('kode mengikuti segmen kode item: tipe 2 karakter, kategori 3 dan unik per tipe', async () => {
    const body = { name: 'X', stockable: true, lotControl: false };
    for (const code of ['R', 'RMX', 'R-']) {
      await http('post', 'item-types', { ...body, code }).expect(400);
    }
    const [raw, finished] = [await type('RM'), await type('FG')];
    await category(raw.id, { code: 'HV' }).expect(400);
    await category(raw.id).expect(204);
    expect((await category(raw.id).expect(409)).body.code).toBe('CODE_TAKEN');
    await category(finished.id).expect(204);
    expect(await list(`item-categories?itemTypeId=${raw.id}`)).toHaveLength(1);
  });

  it('tipe tidak bisa dinonaktifkan selama kategorinya aktif, dan sebaliknya', async () => {
    const raw = await type('RM');
    await category(raw.id).expect(204);
    await setActive('item-types', raw, false).expect(409);
    const [row] = await list('item-categories');
    await setActive('item-categories', row, false).expect(204);
    await setActive('item-types', raw, false).expect(204);
    await setActive('item-categories', { ...row, version: 2 }, true).expect(409);
    expect((await category(raw.id, { code: 'DUP' })).body.code).toBe('PARENT_INACTIVE');
  });
});

describe('Kode alasan', () => {
  const reason = { code: 'TOLLIN', name: 'Titipan customer', direction: 'IN' };

  it('REQ-4.17: menyimpan arah, penanda nilai nol, dan penanda stok customer', async () => {
    const flags = { zeroValue: true, customerOwned: true };
    await http('post', 'reason-codes', { ...reason, ...flags, direction: 'X' }).expect(400);
    await http('post', 'reason-codes', reason).expect(400);
    expect(await create('reason-codes', { ...reason, ...flags })).toMatchObject({
      ...reason,
      ...flags,
    });
  });

  it('stok milik customer harus bernilai nol, juga di database', async () => {
    const wrong = { zeroValue: false, customerOwned: true };
    const { body } = await http('post', 'reason-codes', { ...reason, ...wrong }).expect(400);
    expect(body.code).toBe('CUSTOMER_STOCK_HAS_VALUE');
    const row = await create('reason-codes', { ...reason, zeroValue: true, customerOwned: true });
    const change = { name: 'X', direction: 'IN', ...wrong, version: 1 };
    await http('put', `reason-codes/${row.id}`, change).expect(400);
    await expect(admin.query('update mdm.reason_code set zero_value = false')).rejects.toThrow(
      'reason_code_customer_owned_ck',
    );
  });
});

describe('Mata uang, termin, dan vendor', () => {
  const vendor = {
    code: 'V-001',
    name: 'Vendor Contoh',
    type: 'GOODS',
    npwp: '00.000.000.0-000.000',
    city: '',
    phone: '021-0000000',
    paymentTermId: null as string | null,
  };

  it('mata uang memakai kode 3 huruf dan termin 0 sampai 365 hari', async () => {
    for (const code of ['ID', 'IDRX', 'ID1']) {
      await http('post', 'currencies', { code, name: 'X' }).expect(400);
    }
    await create('currencies', { code: 'idr', name: 'Rupiah' });
    for (const days of [-1, 366, 1.5, '30', null]) {
      await http('post', 'payment-terms', { code: 'T', name: 'X', days }).expect(400);
    }
    const { body } = await http('post', 'payment-terms', { code: 'T', name: 'X', days: 'abc' });
    expect(body.details.fields).toEqual([
      { field: 'days', problem: 'harus berupa bilangan bulat' },
    ]);
    expect(
      await create('payment-terms', { code: 'NET30', name: '30 hari', days: 30 }),
    ).toMatchObject({ days: 30 });
  });

  it('vendor: NPWP disimpan sebagai 15 atau 16 angka, isian lain diperiksa', async () => {
    for (const wrong of [
      { npwp: '123' },
      { npwp: '12345678901234567' },
      { npwp: 'A00000000000000' },
      { phone: 'telepon' },
      { type: 'LAIN' },
    ]) {
      await http('post', 'vendors', { ...vendor, ...wrong }).expect(400);
    }
    expect(await create('vendors', vendor)).toMatchObject({
      npwp: '000000000000000',
      city: null,
      phone: '021-0000000',
      paymentTerm: null,
    });
    await create('vendors', { ...vendor, code: 'V-002', npwp: '0000 0000 0000 0000' });
    expect((await list('vendors?type=SUBCON')).length).toBe(0);
    expect((await list('vendors?type=GOODS')).length).toBe(2);
  });

  it('NPWP hanya dikirim ke role yang memerlukannya', async () => {
    await create('vendors', vendor);
    const seen = async (role: RoleCode) =>
      (await list('vendors', await user(role.toLowerCase(), [role])))[0].npwp;
    for (const role of ['PROCUREMENT', 'FINANCE', 'DIRECTOR', 'AUDITOR'] as const) {
      expect(await seen(role)).toBe('000000000000000');
    }
    for (const role of ['WAREHOUSE', 'PRODUCTION_OPERATOR', 'DEPT_USER'] as const) {
      expect(await seen(role)).toBeNull();
    }
  });

  it('termin yang dipakai vendor aktif tidak bisa dinonaktifkan', async () => {
    const term = await create('payment-terms', { code: 'NET30', name: '30 hari', days: 30 });
    const row = await create('vendors', { ...vendor, paymentTermId: term.id });
    expect(row.paymentTerm).toMatchObject({ code: 'NET30' });
    await setActive('payment-terms', term, false).expect(409);
    await setActive('vendors', row, false).expect(204);
    await setActive('payment-terms', term, false).expect(204);
    await setActive('vendors', { ...row, version: 2 }, true).expect(409);
    const { code: _, ...fields } = { ...vendor, paymentTermId: term.id };
    await http('put', `vendors/${row.id}`, { ...fields, version: 2 }).expect(409);
    await http('put', `vendors/${row.id}`, { ...fields, paymentTermId: null, version: 2 }).expect(
      204,
    );
  });
});

it('ubah dan nonaktif menolak versi usang di semua master referensi, dan tercatat di audit', async () => {
  const { id: itemTypeId } = await create('item-types', {
    code: 'ZZ',
    name: 'X',
    stockable: true,
    lotControl: false,
  });
  const cases: [string, object][] = [
    ['uoms', {}],
    ['item-types', { stockable: false, lotControl: true }],
    [
      'item-categories',
      { defaultLotStatus: 'PASS', costClass: 'UNM', overReceiptPct: '2.5', materialGroup: 'INK' },
    ],
    ['reason-codes', { direction: 'OUT', zeroValue: false, customerOwned: false }],
    ['currencies', {}],
    ['payment-terms', { days: 1 }],
    ['vendors', { type: 'GOODS', npwp: null, city: null, phone: null, paymentTermId: null }],
  ];
  for (const [resource, fields] of cases) {
    const code = { 'item-types': 'AA', 'item-categories': 'AAA' }[resource] ?? 'AAA';
    const parent = resource === 'item-categories' ? { itemTypeId } : {};
    const row = await create(resource, { code, name: 'Awal', ...fields, ...parent });
    const change = { name: 'Akhir', ...fields };
    await http('put', `${resource}/${row.id}`, { ...change, version: 9 }).expect(409);
    await http('put', `${resource}/${row.id}`, { ...change, version: 1, code: 'BBB' }).expect(400);
    await http('put', `${resource}/${row.id}`, { ...change, version: 1 }).expect(204);
    await setActive(resource, row, false).expect(409);
    await setActive(resource, { ...row, version: 2 }, false).expect(204);
    expect(await list(`${resource}?search=akhir`)).toMatchObject([
      { code, name: 'Akhir', active: false, version: 3 },
    ]);
    const { rows } = await admin.query(
      `select split_part(action, '.', 2) as change from audit.event where entity_id = $1 order by id`,
      [row.id],
    );
    expect(rows.map((event) => event.change)).toEqual(['created', 'updated', 'deactivated']);
  }
});
