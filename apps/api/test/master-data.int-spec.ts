import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOCATION_TYPES } from '../src/modules/master-data/organization.dto.js';
import { loadConfig } from '../src/platform/config/app-config.js';
import { startTestApp, WEB_ORIGIN } from './support/test-app.ts';
import { createTestDatabase } from './support/test-database.ts';
import { createSignedInUser, type SignedInUser } from './support/test-users.ts';

const { organizationId } = loadConfig({});

let admin: Client;
let app: INestApplication<Server>;
let bu: Record<string, string>;
/** Pengelola master yang ditugaskan di Printing dan Lem, tidak di Engineering. */
let master: SignedInUser;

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
  await admin.query('truncate audit.event, core.app_user, core.business_unit cascade');
  const { rows } = await admin.query(
    `insert into core.business_unit (organization_id, code, name)
     values ($1, 'PRT', 'Printing'), ($1, 'ENG', 'Engineering'), ($1, 'LEM', 'Lem')
     returning code, id`,
    [organizationId],
  );
  bu = Object.fromEntries(rows.map((row) => [row.code, row.id]));
  master = await createSignedInUser(admin, organizationId, {
    username: 'master',
    roles: ['MASTER_DATA'],
    buIds: [bu.PRT!, bu.LEM!],
  });
});

const http = (method: 'get' | 'post' | 'put', path: string, body?: object, as = master) =>
  request(app.getHttpServer())
    [method](`/api/v1/${path}`)
    .set('Origin', WEB_ORIGIN)
    .set('Cookie', as.cookie)
    .send(body);

const list = async (path: string, as = master) =>
  (await http('get', path, undefined, as).expect(200)).body;
const codes = async (path: string, as = master): Promise<string[]> =>
  (await list(path, as)).items.map((item: { code: string }) => item.code);
/** Membuat data lewat API, lalu mengembalikan baris yang tampil di daftar. */
async function create(resource: string, body: { code: string; [field: string]: unknown }) {
  await http('post', resource, body).expect(204);
  return (await list(`${resource}?search=${body.code}`)).items[0];
}
const setActive = (resource: string, row: { id: string }, version: number, active: boolean) =>
  http('put', `${resource}/${row.id}/active`, { version, active });

const warehouse = (code = 'WH-PRINT', businessUnitId = bu.PRT!) =>
  create('warehouses', { code, name: 'Gudang uji', businessUnitId, address: '' });
const location = (warehouseId: string, code = 'PRT-RM', fields = {}) =>
  create('locations', {
    code,
    name: 'Lokasi uji',
    warehouseId,
    type: 'RM',
    ioCode: '',
    binControl: false,
    ...fields,
  });

describe('Business Unit', () => {
  it('REQ-4.1: kode unik, juga bila dibuat bersamaan, dan ditulis dengan huruf besar', async () => {
    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        http('post', 'business-units', { code: ' baru ', name: 'Baru' }),
      ),
    );
    expect(responses.map(({ status }) => status).sort()).toEqual([204, 409, 409, 409, 409]);
    expect(responses.find(({ status }) => status === 409)!.body.code).toBe('CODE_TAKEN');
    expect(await codes('business-units')).toEqual(['BARU', 'ENG', 'LEM', 'PRT']);
  });

  it('pengelola master melihat semua BU, role lain hanya BU-nya', async () => {
    const gudang = await createSignedInUser(admin, organizationId, {
      username: 'gudang',
      roles: ['WAREHOUSE'],
      buIds: [bu.LEM!],
    });
    expect(await codes('business-units', gudang)).toEqual(['LEM']);
  });

  it('tidak bisa dinonaktifkan selama masih punya gudang atau departemen aktif', async () => {
    const gudang = await warehouse();
    const { body } = await setActive('business-units', { id: bu.PRT! }, 1, false).expect(409);
    expect(body.code).toBe('STILL_IN_USE');
    await setActive('warehouses', gudang, 1, false).expect(204);
    await create('departments', { code: 'PROD', name: 'Produksi', businessUnitId: bu.PRT });
    await setActive('business-units', { id: bu.PRT! }, 1, false).expect(409);
    await setActive('business-units', { id: bu.LEM! }, 1, false).expect(204);
    expect(await codes('business-units?active=false')).toEqual(['LEM']);
  });
});

describe('Gudang dan departemen', () => {
  it('REQ-4.2: gudang wajib punya satu BU yang dikenal, aktif, dan ditugaskan ke pembuatnya', async () => {
    const body = { code: 'WH-X', name: 'Gudang', address: null };
    await http('post', 'warehouses', body).expect(400);
    const other = await http('post', 'warehouses', { ...body, businessUnitId: bu.ENG }).expect(403);
    expect(other.body.code).toBe('BU_FORBIDDEN');
    await setActive('business-units', { id: bu.LEM! }, 1, false).expect(204);
    const inactive = await http('post', 'warehouses', { ...body, businessUnitId: bu.LEM });
    expect(inactive.body.code).toBe('PARENT_INACTIVE');
    expect(await warehouse()).toMatchObject({
      code: 'WH-PRINT',
      address: null,
      active: true,
      version: 1,
      businessUnit: { code: 'PRT' },
    });
  });

  it('data BU lain tidak bisa dibaca maupun diubah', async () => {
    const gudang = await warehouse();
    const lain = await createSignedInUser(admin, organizationId, {
      username: 'master-eng',
      roles: ['MASTER_DATA'],
      buIds: [bu.ENG!],
    });
    expect(await codes('warehouses', lain)).toEqual([]);
    expect(await codes(`warehouses?businessUnitId=${bu.PRT}`, lain)).toEqual([]);
    const change = { name: 'Diubah', address: null, version: 1 };
    await http('put', `warehouses/${gudang.id}`, change, lain).expect(403);
    await http('put', `warehouses/${gudang.id}/active`, { version: 1, active: false }, lain).expect(
      403,
    );
  });

  it('departemen tanpa BU tampil untuk semua BU', async () => {
    await create('departments', { code: 'UMUM', name: 'Umum', businessUnitId: null });
    await create('departments', { code: 'PROD', name: 'Produksi', businessUnitId: bu.PRT });
    const lem = await createSignedInUser(admin, organizationId, {
      username: 'lem',
      roles: ['DEPT_USER'],
      buIds: [bu.LEM!],
    });
    expect(await codes('departments', lem)).toEqual(['UMUM']);
    expect(await codes(`departments?businessUnitId=${bu.PRT}`)).toEqual(['PROD']);
    await http('post', 'departments', { code: 'X', name: 'X', businessUnitId: bu.ENG }).expect(403);
  });

  it('perubahan dari data yang usang ditolak, kode dan BU tidak bisa diubah, semua tercatat', async () => {
    const gudang = await warehouse();
    const path = `warehouses/${gudang.id}`;
    await http('put', path, { name: 'Baru', address: 'Jalan Uji', version: 1 }).expect(204);
    const stale = await http('put', path, { name: 'Usang', address: null, version: 1 }).expect(409);
    expect(stale.body.code).toBe('VERSION_CONFLICT');
    await http('put', path, { name: 'X', address: null, version: 2, code: 'LAIN' }).expect(400);
    await http('put', path, {
      name: 'X',
      address: null,
      version: 2,
      businessUnitId: bu.LEM,
    }).expect(400);
    expect((await list('warehouses')).items).toMatchObject([
      { code: 'WH-PRINT', name: 'Baru', address: 'Jalan Uji', version: 2 },
    ]);
    const { rows } = await admin.query(
      'select action, actor_user_id, entity_id from audit.event order by id',
    );
    expect(rows).toEqual([
      { action: 'warehouse.created', actor_user_id: master.userId, entity_id: gudang.id },
      { action: 'warehouse.updated', actor_user_id: master.userId, entity_id: gudang.id },
    ]);
  });
});

describe('Lokasi', () => {
  it('REQ-4.3: lokasi wajib punya satu gudang dan satu tipe yang dikenal', async () => {
    const { id: warehouseId } = await warehouse();
    const body = { code: 'L1', name: 'Lokasi', ioCode: null, binControl: false };
    await http('post', 'locations', { ...body, type: 'RM' }).expect(400);
    await http('post', 'locations', { ...body, warehouseId }).expect(400);
    await http('post', 'locations', { ...body, warehouseId, type: 'LAIN' }).expect(400);
    const unknown = { ...body, warehouseId: bu.PRT, type: 'RM' };
    expect((await http('post', 'locations', unknown).expect(400)).body.code).toBe('PARENT_UNKNOWN');
    expect(await location(warehouseId, 'L1', { ioCode: '321' })).toMatchObject({
      type: 'RM',
      ioCode: '321',
      warehouse: { code: 'WH-PRINT' },
    });
  });

  it('REQ-4.4: tipe TRIAL_RND tersedia, dan daftar tipe sama dengan di database', async () => {
    const { id } = await warehouse();
    expect(await location(id, 'PRT-RND', { type: 'TRIAL_RND' })).toMatchObject({
      type: 'TRIAL_RND',
    });
    const { rows } = await admin.query(
      `select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'location_type_ck'`,
    );
    const types = [...rows[0].def.matchAll(/'([A-Z0-9_]+)'/g)].map((match) => match[1]);
    expect(types.sort()).toEqual([...LOCATION_TYPES].sort());
  });

  it('lokasi di gudang BU lain tidak bisa dibuat, dibaca, atau diubah', async () => {
    const { rows } = await admin.query(
      `with w as (insert into mdm.warehouse (organization_id, code, name, business_unit_id)
                  values ($1, 'WH-ENG', 'Gudang', $2) returning id)
       insert into mdm.location (organization_id, code, name, warehouse_id, type, bin_control)
       select $1, 'ENG-RM', 'Lokasi', id, 'RM', true from w returning id, warehouse_id`,
      [organizationId, bu.ENG],
    );
    const fields = { name: 'X', type: 'RM', ioCode: null, binControl: true };
    const { id, warehouse_id: warehouseId } = rows[0];
    await http('post', 'locations', { ...fields, code: 'X', warehouseId }).expect(403);
    await http('put', `locations/${id}`, { ...fields, version: 1 }).expect(403);
    await http('post', 'bins', { code: 'X', locationId: id }).expect(403);
    expect(await codes('locations')).toEqual([]);
  });

  it('bisa disaring, diurutkan, dan dibagi per halaman', async () => {
    const { id } = await warehouse();
    await location(id, 'A-1', { name: 'Zeta' });
    await location(id, 'A-2', { name: 'Alfa', type: 'FG' });
    await location(id, 'B-1', { name: 'Beta', binControl: true });
    expect(await codes('locations?sort=-code')).toEqual(['B-1', 'A-2', 'A-1']);
    expect(await codes('locations?sort=name')).toEqual(['A-2', 'B-1', 'A-1']);
    expect(await codes('locations?type=FG')).toEqual(['A-2']);
    expect(await codes('locations?binControl=true')).toEqual(['B-1']);
    expect(await codes(`locations?warehouseId=${bu.PRT}`)).toEqual([]);
    expect(await codes('locations?search=bet')).toEqual(['B-1']);
    expect(await list('locations?page=2&pageSize=2')).toMatchObject({
      items: [{ code: 'B-1' }],
      total: 3,
    });
    await http('get', 'locations?sort=createdAt').expect(400);
  });

  it('lokasi baru menunggu penonaktifan gudang yang sedang berjalan, lalu ditolak', async () => {
    const { id: warehouseId } = await warehouse();
    await admin.query('begin');
    await admin.query('update mdm.warehouse set active = false where id = $1', [warehouseId]);
    const body = {
      code: 'L1',
      name: 'Lokasi',
      warehouseId,
      type: 'RM',
      ioCode: null,
      binControl: false,
    };
    const creating = http('post', 'locations', body).then((response) => response);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await admin.query('commit');
    expect((await creating).body.code).toBe('PARENT_INACTIVE');
  });
});

describe('Bin', () => {
  it('REQ-4.5: bin ditolak di lokasi tanpa kontrol bin, juga oleh database', async () => {
    const { id } = await warehouse();
    const plain = await location(id, 'PRT-FG');
    const binned = await location(id, 'PRT-RM', { binControl: true });
    const denied = await http('post', 'bins', { code: 'FG-1', locationId: plain.id }).expect(400);
    expect(denied.body.code).toBe('BIN_NOT_ALLOWED');
    for (const control of [true, false]) {
      await expect(
        admin.query(
          `insert into mdm.bin (organization_id, code, location_id, bin_control)
           values ($1, 'FG-1', $2, $3)`,
          [organizationId, plain.id, control],
        ),
      ).rejects.toThrow(control ? 'bin_location_fk' : 'bin_control_ck');
    }
    expect(await create('bins', { code: 'prt-rm-a01', locationId: binned.id })).toMatchObject({
      code: 'PRT-RM-A01',
      location: { code: 'PRT-RM' },
    });
  });

  it('kontrol bin tidak bisa dimatikan bila lokasinya sudah punya bin', async () => {
    const { id } = await warehouse();
    const lokasi = await location(id, 'PRT-RM', { binControl: true });
    const off = { name: 'Lokasi', type: 'RM', ioCode: null, binControl: false };
    await http('put', `locations/${lokasi.id}`, { ...off, version: 1 }).expect(204);
    await http('put', `locations/${lokasi.id}`, { ...off, binControl: true, version: 2 }).expect(
      204,
    );
    await create('bins', { code: 'A01', locationId: lokasi.id });
    const { body } = await http('put', `locations/${lokasi.id}`, { ...off, version: 3 }).expect(
      409,
    );
    expect(body.code).toBe('STILL_IN_USE');
  });

  it('nonaktif dari bawah ke atas, aktif dari atas ke bawah', async () => {
    const gudang = await warehouse();
    const lokasi = await location(gudang.id, 'PRT-RM', { binControl: true });
    const bin = await create('bins', { code: 'A01', locationId: lokasi.id });
    await setActive('warehouses', gudang, 1, false).expect(409);
    await setActive('locations', lokasi, 1, false).expect(409);
    await setActive('bins', bin, 1, false).expect(204);
    await setActive('locations', lokasi, 1, false).expect(204);
    await setActive('warehouses', gudang, 1, false).expect(204);
    expect((await setActive('bins', bin, 2, true)).body.code).toBe('PARENT_INACTIVE');
    expect((await setActive('locations', lokasi, 2, true)).body.code).toBe('PARENT_INACTIVE');
    await setActive('warehouses', gudang, 2, true).expect(204);
    await setActive('locations', lokasi, 2, true).expect(204);
    await setActive('bins', bin, 2, true).expect(204);
  });
});
