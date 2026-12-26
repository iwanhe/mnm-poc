import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Prisma } from '../src/generated/prisma/client.js';
import { UomConverter } from '../src/modules/master-data/uom-converter.service.js';
import type { RoleCode } from '../src/platform/auth/roles.js';
import { loadConfig } from '../src/platform/config/app-config.js';
import { DbService } from '../src/platform/db/db.service.js';
import { startTestApp, WEB_ORIGIN } from './support/test-app.ts';
import { createTestDatabase } from './support/test-database.ts';
import { createSignedInUser, type SignedInUser } from './support/test-users.ts';

const { organizationId } = loadConfig({});

let admin: Client;
let app: INestApplication<Server>;
let maker: SignedInUser;
let master: SignedInUser;
let finance: SignedInUser;
/** Id tipe, kategori, dan satuan menurut kodenya. */
let id: Record<string, string>;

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
    'truncate audit.event, core.app_user, core.doc_sequence, mdm.uom, mdm.item_type cascade',
  );
  [maker, master, finance] = [
    await user('dewi', ['DEPT_USER']),
    await user('mira', ['MASTER_DATA']),
    await user('fina', ['FINANCE']),
  ];
  const { rows } = await admin.query(
    `with t as (insert into mdm.item_type (organization_id, code, name, stockable, lot_control)
                values ($1, 'RM', 'Raw', true, true), ($1, 'JS', 'Jasa', false, false)
                returning id, code),
          c as (insert into mdm.item_category (organization_id, item_type_id, code, name, cost_class)
                select $1, t.id, v.code, v.code, 'KERTAS'
                  from t join (values ('RM', 'HVS'), ('RM', 'TNT'), ('JS', 'SRV')) v(type, code)
                    on v.type = t.code returning id, code),
          u as (insert into mdm.uom (organization_id, code, name)
                values ($1, 'KG', 'Kilogram'), ($1, 'RIM', 'Rim'), ($1, 'LBR', 'Lembar')
                returning id, code)
     select code, id from t union all select code, id from c union all select code, id from u`,
    [organizationId],
  );
  id = Object.fromEntries(rows.map((row) => [row.code, row.id]));
});

const http = (
  as: SignedInUser,
  method: 'get' | 'post' | 'put',
  path: string,
  body?: object,
  key: string = randomUUID(),
) =>
  request(app.getHttpServer())
    [method](`/api/v1/${path}`)
    .set('Origin', WEB_ORIGIN)
    .set('Cookie', as.cookie)
    .set('Idempotency-Key', key)
    .send(body);

const paper = () => ({
  name: 'Kertas HVS 80 gsm',
  itemCategoryId: id.HVS,
  uomId: id.RIM,
  minStock: '0',
  erpItemCode: null as string | null,
});
const createItem = async (fields = {}) =>
  (await http(master, 'post', 'items', { ...paper(), ...fields }).expect(201)).body as {
    id: string;
    code: string;
  };
const findItem = async (code: string) =>
  (await http(master, 'get', `items?search=${code}`).expect(200)).body.items[0];

describe('Item', () => {
  it('REQ-4.8: kode AA.BBB.CCCCCCCCCC berurutan per kategori, juga bila dibuat bersamaan', async () => {
    const codes = await Promise.all(Array.from({ length: 12 }, () => createItem()));
    expect(codes.map(({ code }) => code).sort()).toEqual(
      Array.from({ length: 12 }, (_, i) => `RM.HVS.${String(i + 1).padStart(10, '0')}`),
    );
    expect((await createItem({ itemCategoryId: id.TNT })).code).toBe('RM.TNT.0000000001');
  });

  it('klik ganda dengan Idempotency-Key yang sama hanya membuat satu item', async () => {
    const key = randomUUID();
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => http(master, 'post', 'items', paper(), key)),
    );
    expect(new Set(responses.map(({ body }) => body.code))).toEqual(new Set(['RM.HVS.0000000001']));
  });

  it('REQ-4.9: kode, kategori, dan satuan tidak bisa diubah setelah item dibuat', async () => {
    const item = await createItem();
    const change = {
      name: 'Baru',
      minStock: '10.5',
      erpItemCode: null,
      stockable: true,
      lotControl: false,
      costClass: 'lain',
      version: 1,
    };
    for (const extra of [{ code: 'X' }, { itemCategoryId: id.TNT }, { uomId: id.KG }]) {
      await http(master, 'put', `items/${item.id}`, { ...change, ...extra }).expect(400);
    }
    await http(master, 'put', `items/${item.id}`, change).expect(204);
    await http(master, 'put', `items/${item.id}`, change).expect(409);
    expect(await findItem(item.code)).toMatchObject({
      code: item.code,
      name: 'Baru',
      minStock: '10.5',
      costClass: 'LAIN',
      lotControl: false,
      uom: { code: 'RIM' },
    });
  });

  it('REQ-4.10: stockable dan lot dari tipe, kelas biaya dari kategori, dan bisa ditentukan sendiri', async () => {
    expect(await findItem((await createItem()).code)).toMatchObject({
      stockable: true,
      lotControl: true,
      costClass: 'KERTAS',
      itemType: { code: 'RM' },
    });
    expect(await findItem((await createItem({ itemCategoryId: id.SRV })).code)).toMatchObject({
      stockable: false,
      lotControl: false,
    });
    expect(await findItem((await createItem({ stockable: false })).code)).toMatchObject({
      stockable: false,
      lotControl: false,
    });
    const wrong = { ...paper(), stockable: false, lotControl: true };
    const { body } = await http(master, 'post', 'items', wrong).expect(400);
    expect(body.code).toBe('LOT_WITHOUT_STOCK');
  });

  it('REQ-4.11: kode ERP unik bila diisi, saat membuat dan mengubah', async () => {
    await createItem({ erpItemCode: 'ERP-1' });
    const other = await createItem();
    await createItem();
    const duplicate = await http(master, 'post', 'items', { ...paper(), erpItemCode: 'ERP-1' });
    expect(duplicate.body.code).toBe('ERP_CODE_TAKEN');
    const { name, costClass, stockable, lotControl } = await findItem(other.code);
    const change = { name, costClass, stockable, lotControl, minStock: '0', version: 1 };
    const update = await http(master, 'put', `items/${other.id}`, {
      ...change,
      erpItemCode: 'ERP-1',
    });
    expect(update.body.code).toBe('ERP_CODE_TAKEN');
    // Nomor yang gagal tidak hilang.
    expect((await createItem()).code).toBe('RM.HVS.0000000004');
  });

  it('kategori dan satuan yang dipakai item aktif tidak bisa dinonaktifkan', async () => {
    const item = await createItem();
    const off = (path: string, version = 1) =>
      http(master, 'put', `${path}/active`, { version, active: false });
    await off(`item-categories/${id.HVS}`).expect(409);
    await off(`uoms/${id.RIM}`).expect(409);
    await off(`items/${item.id}`).expect(204);
    await off(`item-categories/${id.HVS}`).expect(204);
    await off(`uoms/${id.RIM}`).expect(204);
    await http(master, 'put', `items/${item.id}/active`, { version: 2, active: true }).expect(409);
    await http(master, 'post', 'items', paper()).expect(409);
  });
});

describe('Konversi satuan', () => {
  it('REQ-4.6: konversi khusus item didahulukan atas konversi standar, dua arah', async () => {
    const special = await createItem();
    const plain = await createItem();
    const add = (factor: string, itemId: string | null) =>
      http(master, 'post', 'uom-conversions', {
        fromUomId: id.RIM,
        toUomId: id.LBR,
        factor,
        itemId,
      });
    await add('500', null).expect(204);
    await add('480', special.id).expect(204);
    await add('490', special.id).expect(409);
    await add('510', null).expect(409);

    const converter = app.get(UomConverter);
    const convert = (itemId: string, from: string, to: string, quantity: string) =>
      app.get(DbService).run(master, async (tx) => {
        const result = await converter.convert(tx, {
          itemId,
          fromUomId: id[from]!,
          toUomId: id[to]!,
          quantity: new Prisma.Decimal(quantity),
        });
        return result.toFixed();
      });
    expect(await convert(special.id, 'RIM', 'LBR', '2')).toBe('960');
    expect(await convert(plain.id, 'RIM', 'LBR', '2')).toBe('1000');
    expect(await convert(special.id, 'LBR', 'RIM', '240')).toBe('0.5');
    expect(await convert(plain.id, 'LBR', 'RIM', '1')).toBe('0.002');
    expect(await convert(special.id, 'LBR', 'RIM', '1')).toBe('0.002083');
    expect(await convert(plain.id, 'KG', 'KG', '7')).toBe('7');
    await expect(convert(plain.id, 'KG', 'RIM', '1')).rejects.toMatchObject({
      response: { code: 'CONVERSION_MISSING' },
    });

    const { body } = await http(master, 'get', `uom-conversions?search=${special.code}`);
    await http(master, 'put', `items/${special.id}/active`, { version: 1, active: false }).expect(
      409,
    );
    await http(master, 'put', `uom-conversions/${body.items[0].id}/active`, {
      version: 1,
      active: false,
    }).expect(204);
    expect(await convert(special.id, 'RIM', 'LBR', '2')).toBe('1000');
  });
});

describe('Request item', () => {
  const draft = (fields = {}) => ({
    itemName: 'Kertas HVS 80 gsm',
    itemCategoryId: id.HVS,
    uomId: id.RIM,
    stockable: true,
    purpose: 'Bahan cetak brosur',
    ...fields,
  });
  const create = async (fields = {}, as = maker): Promise<string> =>
    (await http(as, 'post', 'item-requests', draft(fields)).expect(201)).body.id;
  const detail = async (requestId: string, as = maker) =>
    (await http(as, 'get', `item-requests/${requestId}`).expect(200)).body;
  /** Menjalankan command dengan versi terbaru. */
  const command = async (as: SignedInUser, requestId: string, name: string, viewer = as) =>
    http(as, 'post', `item-requests/${requestId}/${name}`, {
      version: (await detail(requestId, viewer)).version,
    });
  const submit = async (requestId: string, as = maker) =>
    expect((await command(as, requestId, 'submit')).status).toBe(204);
  const decide = async (as: SignedInUser, requestId: string, decision = 'approve', body = {}) => {
    const { decidableStepId } = await detail(requestId, as);
    return http(as, 'post', `approvals/steps/${decidableStepId}/${decision}`, body);
  };

  it('Simulasi 1 (REQ-4.8, REQ-4.12, REQ-4.14): non-stock dua level sampai item terbentuk', async () => {
    const requestId = await create({ itemCategoryId: id.SRV, stockable: false });
    expect(await detail(requestId)).toMatchObject({
      requestNo: expect.stringMatching(/^IR-MNM-\d{4}-0001$/),
      status: 'DRAFT',
      mine: true,
      decidableStepId: null,
    });
    await submit(requestId);
    expect((await detail(requestId, finance)).decidableStepId).toBeNull();
    expect((await decide(master, requestId)).status).toBe(204);
    expect((await detail(requestId)).status).toBe('SUBMITTED');
    expect((await command(master, requestId, 'create-item')).body.code).toBe(
      'REQUEST_NOT_APPROVED',
    );
    expect((await decide(finance, requestId, 'approve', { note: 'Beban jasa' })).status).toBe(204);
    expect((await detail(requestId)).status).toBe('APPROVED');

    const { body } = await command(master, requestId, 'create-item');
    expect(body.code).toBe('JS.SRV.0000000001');
    expect(await detail(requestId)).toMatchObject({
      status: 'ITEM_CREATED',
      item: { code: body.code },
      approvals: [
        {
          status: 'APPROVED',
          submittedBy: 'dewi',
          steps: [
            { roleName: 'Master Data', actedBy: 'mira' },
            { roleName: 'Finance', actedBy: 'fina', note: 'Beban jasa' },
          ],
        },
      ],
    });
    expect(await findItem(body.code)).toMatchObject({
      stockable: false,
      requestNo: expect.stringContaining('IR-MNM-'),
    });
  });

  it('Simulasi 2 (REQ-5.15): Master Data tidak bisa menyetujui request-nya sendiri', async () => {
    const requestId = await create({}, master);
    const alone = await command(master, requestId, 'submit');
    expect(alone.body.code).toBe('NO_APPROVER');
    const other = await user('maya', ['MASTER_DATA']);
    await submit(requestId, master);
    expect((await detail(requestId, master)).decidableStepId).toBeNull();
    const { decidableStepId } = await detail(requestId, other);
    const own = await http(master, 'post', `approvals/steps/${decidableStepId}/approve`, {});
    expect(own.body.code).toBe('OWN_DOCUMENT');
    expect((await decide(other, requestId)).status).toBe(204);
  });

  it('REQ-4.12: item stock cukup disetujui Master Data', async () => {
    const requestId = await create();
    await submit(requestId);
    await decide(master, requestId);
    expect((await detail(requestId)).status).toBe('APPROVED');
  });

  it('REQ-4.13: approver melihat item aktif bernama sama atau mirip di kategori yang sama', async () => {
    const same = await createItem({ name: 'KERTAS  hvs 80 GSM' });
    const contains = await createItem({ name: 'Kertas HVS 80 gsm A4' });
    await createItem({ name: 'Kertas HVS 80 gsm', itemCategoryId: id.TNT });
    await createItem({ name: 'Karton 100%_' });
    const inactive = await createItem();
    await http(master, 'put', `items/${inactive.id}/active`, { version: 1, active: false });
    const requestId = await create();
    await submit(requestId);
    const codes = (await detail(requestId, master)).similarItems.map(
      (i: { code: string }) => i.code,
    );
    expect(codes).toEqual([same.code, contains.code]);
    const wildcard = await create({ itemName: '%' });
    expect((await detail(wildcard)).similarItems).toMatchObject([{ name: 'Karton 100%_' }]);
  });

  it('REQ-4.14: item dari satu request hanya terbentuk sekali, juga bila bersamaan', async () => {
    const requestId = await create();
    await submit(requestId);
    await decide(master, requestId);
    const { version } = await detail(requestId);
    const path = `item-requests/${requestId}/create-item`;
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => http(master, 'post', path, { version })),
    );
    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409, 409, 409, 409]);
    const { rows } = await admin.query('select count(*)::int as n from mdm.item');
    expect(rows[0].n).toBe(1);
  });

  it('ditolak bisa diperbaiki lalu diajukan ulang; riwayatnya tetap ada', async () => {
    const requestId = await create();
    await submit(requestId);
    const change = draft({ itemName: 'Kertas HVS 100 gsm' });
    const locked = await http(maker, 'put', `item-requests/${requestId}`, {
      ...change,
      version: 2,
    });
    expect(locked.body.code).toBe('REQUEST_LOCKED');
    await decide(master, requestId, 'reject', { reason: 'Nama kurang jelas' });
    const { version, status } = await detail(requestId);
    expect(status).toBe('REJECTED');
    await http(maker, 'put', `item-requests/${requestId}`, { ...change, version }).expect(204);
    await http(maker, 'put', `item-requests/${requestId}`, { ...change, version }).expect(409);
    await submit(requestId);
    expect((await detail(requestId)).approvals).toMatchObject([
      { status: 'PENDING' },
      { status: 'REJECTED', steps: [{ note: 'Nama kurang jelas' }] },
    ]);
  });

  it('pengaju bisa menarik request menjadi draft, orang lain tidak', async () => {
    const requestId = await create();
    await submit(requestId);
    await http(master, 'post', `item-requests/${requestId}/withdraw`).expect(403);
    await http(maker, 'post', `item-requests/${requestId}/withdraw`).expect(204);
    expect((await detail(requestId)).status).toBe('DRAFT');
    await submit(requestId);
  });

  it('dua pengajuan bersamaan hanya menghasilkan satu approval', async () => {
    const requestId = await create();
    const send = () => http(maker, 'post', `item-requests/${requestId}/submit`, { version: 1 });
    const responses = await Promise.all([send(), send(), send()]);
    expect(responses.map(({ status }) => status).sort()).toEqual([204, 409, 409]);
  });

  it('user lain tidak melihat request yang bukan miliknya, dan tidak bisa mengubahnya', async () => {
    const requestId = await create();
    const other = await user('budi', ['WAREHOUSE']);
    await http(other, 'get', `item-requests/${requestId}`).expect(404);
    await http(other, 'post', `item-requests/${requestId}/submit`, { version: 1 }).expect(404);
    expect((await http(other, 'get', 'item-requests')).body.total).toBe(0);
    await http(master, 'put', `item-requests/${requestId}`, { ...draft(), version: 1 }).expect(403);
    for (const role of ['FINANCE', 'MASTER_DATA', 'DIRECTOR', 'AUDITOR'] as const) {
      const reader = await user(`baca-${role.toLowerCase().replace('_', '-')}`, [role]);
      expect((await http(reader, 'get', 'item-requests')).body.total).toBe(1);
      const { mine } = await detail(requestId, reader);
      expect(mine).toBe(false);
    }
    expect((await http(master, 'get', 'item-requests?mine=true')).body.total).toBe(0);
    expect((await http(maker, 'get', 'item-requests?status=DRAFT')).body.total).toBe(1);
  });

  it('kategori yang nonaktif setelah draft dibuat menahan pengajuan', async () => {
    const requestId = await create();
    await http(master, 'put', `item-categories/${id.HVS}/active`, { version: 1, active: false });
    expect((await command(maker, requestId, 'submit')).body.code).toBe('PARENT_INACTIVE');
  });
});
