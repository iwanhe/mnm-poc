import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RoleCode } from '../src/platform/auth/roles.js';
import { loadConfig } from '../src/platform/config/app-config.js';
import { startTestApp } from './support/test-app.ts';
import { testClient } from './support/test-client.ts';
import { createTestDatabase } from './support/test-database.ts';
import { createSignedInUser, type SignedInUser } from './support/test-users.ts';

const { organizationId } = loadConfig({});

let admin: Client;
let app: INestApplication<Server>;
let sales: SignedInUser;
let master: SignedInUser;
let termId: string;

const http = testClient(() => app);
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
    'truncate audit.event, core.app_user, core.doc_sequence, mdm.payment_term cascade',
  );
  sales = await user('sela', ['SALES']);
  master = await user('mira', ['MASTER_DATA']);
  const { rows } = await admin.query(
    `insert into mdm.payment_term (organization_id, code, name, days)
     values ($1, 'NET30', '30 hari', 30) returning id`,
    [organizationId],
  );
  termId = rows[0].id;
});

const fields = (changes = {}) => ({
  name: 'Customer Contoh',
  npwp: '00.000.000.0-000.000',
  nitku: null,
  address: 'Jalan Contoh No. 1',
  city: 'Kudus',
  contactPerson: null,
  phone: '0291-000000',
  email: 'kontak@example.com',
  paymentTermId: termId,
  ...changes,
});
const customers = async (as = master) =>
  (await http(as, 'get', 'customers').expect(200)).body.items;
const createCustomer = async (changes = {}) => {
  await http(master, 'post', 'customers', { code: null, ...fields(changes) }).expect(204);
  return (await customers()).at(-1);
};

describe('Customer', () => {
  it('REQ-4.16: format NPWP, NITKU, telepon, dan email diperiksa', async () => {
    for (const wrong of [
      { npwp: '123' },
      { nitku: '123' },
      { phone: 'telepon' },
      { email: 'bukan-email' },
      { paymentTermId: null },
      { name: ' ' },
    ]) {
      await http(master, 'post', 'customers', { code: null, ...fields(wrong) }).expect(400);
    }
    expect(await createCustomer({ npwp: '0000 0000 0000 0000', email: '' })).toMatchObject({
      npwp: '0000000000000000',
      email: null,
    });
  });

  it('kode otomatis berurutan juga bila bersamaan; kode sendiri harus unik', async () => {
    await Promise.all(
      Array.from({ length: 6 }, () =>
        http(master, 'post', 'customers', { code: null, ...fields() }).expect(204),
      ),
    );
    expect((await customers()).map((row: { code: string }) => row.code)).toEqual(
      Array.from({ length: 6 }, (_, i) => `C-0000${i + 1}`),
    );
    await http(master, 'post', 'customers', { code: 'lama', ...fields() }).expect(204);
    const { body } = await http(master, 'post', 'customers', { code: 'LAMA', ...fields() });
    expect(body.code).toBe('CODE_TAKEN');
  });

  it('NPWP hanya untuk role yang memerlukannya, dan termin yang dipakai tidak bisa nonaktif', async () => {
    await createCustomer();
    expect((await customers(sales))[0].npwp).toBe('000000000000000');
    expect((await customers(await user('gudang', ['WAREHOUSE'])))[0].npwp).toBeNull();
    const off = { version: 1, active: false };
    await http(master, 'put', `payment-terms/${termId}/active`, off).expect(409);
  });
});

describe('Request customer', () => {
  const create = async (body = {}, as = sales): Promise<string> =>
    (
      await http(as, 'post', 'customer-requests', {
        customerId: null,
        ...fields(),
        ...body,
      }).expect(201)
    ).body.id;
  const detail = async (id: string, as = sales) =>
    (await http(as, 'get', `customer-requests/${id}`).expect(200)).body;
  const submit = async (id: string, as = sales) =>
    http(as, 'post', `customer-requests/${id}/submit`, { version: (await detail(id)).version });
  const decide = async (id: string, decision = 'approve', body = {}) =>
    http(
      master,
      'post',
      `approvals/steps/${(await detail(id, master)).decidableStepId}/${decision}`,
      body,
    );

  it('REQ-4.15: request NEW yang disetujui langsung membuat customer', async () => {
    const id = await create();
    expect(await detail(id)).toMatchObject({ type: 'NEW', status: 'DRAFT', current: null });
    expect((await submit(id)).status).toBe(204);
    expect(await customers()).toEqual([]);
    expect((await decide(id)).status).toBe(204);
    expect(await detail(id)).toMatchObject({ status: 'APPLIED', customer: { code: 'C-00001' } });
    expect(await customers()).toMatchObject([{ code: 'C-00001', name: 'Customer Contoh' }]);
  });

  it('REQ-4.15: request UPDATE memperbarui customer yang dirujuk', async () => {
    const customer = await createCustomer();
    const id = await create({ customerId: customer.id, name: 'Nama Baru', city: 'Semarang' });
    expect(await detail(id, master)).toMatchObject({
      type: 'UPDATE',
      proposed: { name: 'Nama Baru' },
      current: { name: 'Customer Contoh', city: 'Kudus' },
    });
    await submit(id);
    await decide(id);
    expect(await customers()).toMatchObject([
      { id: customer.id, name: 'Nama Baru', city: 'Semarang', version: 2 },
    ]);
    expect(await detail(id)).toMatchObject({ status: 'APPLIED', current: null });
  });

  it('usulan dari data usang tidak menimpa perubahan yang lebih baru', async () => {
    const customer = await createCustomer();
    const id = await create({ customerId: customer.id, name: 'Usulan' });
    await submit(id);
    const direct = { ...fields({ name: 'Perubahan langsung' }), version: 1 };
    await http(master, 'put', `customers/${customer.id}`, direct).expect(204);
    expect((await decide(id)).body.code).toBe('CUSTOMER_CHANGED');
    expect((await detail(id)).status).toBe('SUBMITTED');
    await decide(id, 'reject', { reason: 'Data sudah berubah' });
    expect((await submit(id)).body.code).toBe('CUSTOMER_CHANGED');
    const { version } = await detail(id);
    const again = { ...fields({ name: 'Usulan ulang' }), version };
    await http(sales, 'put', `customer-requests/${id}`, again).expect(204);
    await submit(id);
    expect((await decide(id)).status).toBe(204);
    expect((await customers())[0].name).toBe('Usulan ulang');
  });

  it('request bisa ditarik, terkunci selama menunggu, dan hanya terlihat oleh yang berhak', async () => {
    const id = await create();
    await submit(id);
    const change = { ...fields(), version: 2 };
    expect((await http(sales, 'put', `customer-requests/${id}`, change)).body.code).toBe(
      'WRONG_STATUS',
    );
    const other = await user('sinta', ['SALES']);
    await http(other, 'get', `customer-requests/${id}`).expect(404);
    expect((await http(other, 'get', 'customer-requests')).body.total).toBe(0);
    expect((await http(master, 'get', 'customer-requests')).body.total).toBe(1);
    await http(master, 'put', `customer-requests/${id}`, change).expect(403);
    await http(sales, 'post', `customer-requests/${id}/withdraw`).expect(204);
    expect((await detail(id)).status).toBe('DRAFT');
  });
});
