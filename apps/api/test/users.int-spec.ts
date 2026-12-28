import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createFirstAdmin } from '../scripts/create-first-admin.ts';
import { createOpenApiDocument } from '../src/app.setup.js';
import { hashPassword } from '../src/platform/auth/password.js';
import { ROLE_CODES, type RoleCode } from '../src/platform/auth/roles.js';
import { loadConfig } from '../src/platform/config/app-config.js';
import { startTestApp, WEB_ORIGIN } from './support/test-app.ts';
import { createTestDatabase } from './support/test-database.ts';
import { createSignedInUser } from './support/test-users.ts';

const { organizationId } = loadConfig({});

let admin: Client;
let app: INestApplication<Server>;
let passwordHash: string;
let bu: Record<'PRT' | 'ENG' | 'LEM', string>;
let root: { id: string; cookie: string };

beforeAll(async () => {
  const db = await createTestDatabase();
  await createFirstAdmin(db.migration, {
    organizationId,
    organizationCode: 'MNM',
    organizationName: 'Organisasi Uji',
    username: 'admin',
    displayName: 'Admin Uji',
  });
  passwordHash = await hashPassword('kopi pagi di gudang');
  admin = new Client({ connectionString: db.admin });
  await admin.connect();
  const { rows } = await admin.query('select code, id from core.business_unit');
  bu = Object.fromEntries(rows.map((row) => [row.code, row.id])) as typeof bu;
  app = await startTestApp(db.app);
});

afterAll(async () => {
  await app?.close();
  await admin?.end();
});

beforeEach(async () => {
  await admin.query('truncate audit.event, core.session, core.app_user cascade');
  root = await signedIn('root', ['SYSTEM_ADMIN']);
});

async function signedIn(username: string, roles: RoleCode[], buIds: string[] = []) {
  const user = { username, roles, buIds, passwordHash };
  const { userId: id, cookie } = await createSignedInUser(admin, organizationId, user);
  return { id, cookie };
}

type Method = 'get' | 'post' | 'put';
const call = (cookie: string, method: Method, path: string, body?: object) =>
  request(app.getHttpServer())
    [method](`/api/v1/${path}`)
    .set('Origin', WEB_ORIGIN)
    .set('Cookie', cookie)
    .send(body);

const newUser = {
  username: 'siti',
  displayName: 'Siti Uji',
  roles: ['WAREHOUSE'],
  get businessUnitIds() {
    return [bu.PRT];
  },
};
const listed = async (username: string) => {
  const { body } = await call(root.cookie, 'get', `users?search=${username}`).expect(200);
  return body.items[0];
};

describe('matriks role x endpoint', () => {
  // Endpoint baru wajib ditambahkan di sini; test gagal bila ada yang belum terdaftar.
  const BUSINESS_ROLES = ROLE_CODES.filter((role) => !['SYSTEM_ADMIN', 'AUDITOR'].includes(role));
  const READERS = ROLE_CODES.filter((role) => role !== 'SYSTEM_ADMIN');
  const FINANCE_READERS: RoleCode[] = ['FINANCE', 'DIRECTOR', 'AUDITOR'];
  const TRANSFER_MAKERS: RoleCode[] = ['WAREHOUSE', 'PPIC', 'PRODUCTION_OPERATOR'];
  const GOODS_READERS_ACTIVE: RoleCode[] = ['DEPT_USER', 'DEPT_SUPERVISOR', 'WAREHOUSE'];
  const GOODS_READERS: RoleCode[] = [...GOODS_READERS_ACTIVE, 'FINANCE', 'DIRECTOR', 'AUDITOR'];
  const PR_REQUESTERS: RoleCode[] = ['DEPT_USER', 'DEPT_SUPERVISOR', 'PPIC', 'PROJECT_MANAGER'];
  const PR_READERS: RoleCode[] = [
    ...PR_REQUESTERS,
    'PROCUREMENT',
    'FINANCE',
    'DIRECTOR',
    'AUDITOR',
  ];
  const BUY_READERS: RoleCode[] = ['PROCUREMENT', 'FINANCE', 'DIRECTOR', 'AUDITOR'];
  const ORDER_READERS: RoleCode[] = [...BUY_READERS, 'WAREHOUSE'];
  const QC_READERS: RoleCode[] = [
    'QC',
    'QC_SUPERVISOR',
    'WAREHOUSE',
    'PPIC',
    'PRODUCTION_MANAGER',
    'PRODUCTION_OPERATOR',
    'PROCUREMENT',
    'SALES',
    'DIRECTOR',
    'AUDITOR',
  ];
  const RECIPE_READERS: RoleCode[] = [
    'PPIC',
    'PRODUCTION_MANAGER',
    'PRODUCTION_OPERATOR',
    'QC',
    'QC_SUPERVISOR',
    'SALES',
    'FINANCE',
    'DIRECTOR',
    'AUDITOR',
  ];
  const MARGIN_READERS: RoleCode[] = ['SALES', 'FINANCE', 'DIRECTOR', 'AUDITOR'];
  const INQUIRY_READERS: RoleCode[] = [...MARGIN_READERS, 'PPIC', 'PRODUCTION_MANAGER'];
  const PRICE_READERS: RoleCode[] = [...MARGIN_READERS, 'MASTER_DATA'];
  const SO_READERS: RoleCode[] = [...INQUIRY_READERS, 'WAREHOUSE'];
  const JOB_READERS: RoleCode[] = [...RECIPE_READERS, 'WAREHOUSE', 'PROCUREMENT'];
  const COUNT_READERS: RoleCode[] = ['FINANCE', 'PPIC', 'WAREHOUSE', 'DIRECTOR', 'AUDITOR'];
  const PROJECT_COST_READERS: RoleCode[] = [
    'PROJECT_MANAGER',
    'ENGINEERING_MANAGER',
    'FINANCE',
    'DIRECTOR',
    'AUDITOR',
  ];
  const PAYABLE_READERS: RoleCode[] = ['FINANCE', 'PROCUREMENT', 'DIRECTOR', 'AUDITOR'];
  const RECEIVABLE_READERS: RoleCode[] = ['FINANCE', 'SALES', 'DIRECTOR', 'AUDITOR'];
  const RETURN_READERS: RoleCode[] = [
    'AUDITOR',
    'DIRECTOR',
    'FINANCE',
    'QC',
    'QC_SUPERVISOR',
    'SALES',
    'WAREHOUSE',
  ];
  const WORK_ORDER_READERS: RoleCode[] = [
    ...PROJECT_COST_READERS,
    'PRODUCTION_OPERATOR',
    'WAREHOUSE',
  ];
  const PROJECT_READERS: RoleCode[] = [
    ...PROJECT_COST_READERS,
    'SALES',
    'PROCUREMENT',
    'WAREHOUSE',
  ];
  const ALLOWED: Record<string, readonly RoleCode[]> = {
    'get /api/v1/approvals/delegations': BUSINESS_ROLES,
    'get /api/v1/approvals/delegations/candidates': BUSINESS_ROLES,
    'get /api/v1/approvals/inbox': BUSINESS_ROLES,
    'post /api/v1/approvals/delegations': BUSINESS_ROLES,
    'post /api/v1/approvals/delegations/{id}/revoke': BUSINESS_ROLES,
    'post /api/v1/approvals/steps/{id}/approve': BUSINESS_ROLES,
    'post /api/v1/approvals/steps/{id}/reject': BUSINESS_ROLES,
    'get /api/v1/bins': READERS,
    'post /api/v1/bins': ['MASTER_DATA'],
    'put /api/v1/bins/{id}/active': ['MASTER_DATA'],
    'get /api/v1/business-units': READERS,
    'post /api/v1/business-units': ['MASTER_DATA'],
    'put /api/v1/business-units/{id}': ['MASTER_DATA'],
    'put /api/v1/business-units/{id}/active': ['MASTER_DATA'],
    'get /api/v1/customer-requests': ['SALES', 'MASTER_DATA', 'DIRECTOR', 'AUDITOR'],
    'post /api/v1/customer-requests': ['SALES', 'MASTER_DATA'],
    'get /api/v1/customer-requests/{id}': ['SALES', 'MASTER_DATA', 'DIRECTOR', 'AUDITOR'],
    'put /api/v1/customer-requests/{id}': ['SALES', 'MASTER_DATA'],
    'post /api/v1/customer-requests/{id}/submit': ['SALES', 'MASTER_DATA'],
    'post /api/v1/customer-requests/{id}/withdraw': ['SALES', 'MASTER_DATA'],
    'get /api/v1/customers': READERS,
    'post /api/v1/customers': ['MASTER_DATA'],
    'put /api/v1/customers/{id}': ['MASTER_DATA'],
    'put /api/v1/customers/{id}/active': ['MASTER_DATA'],
    'get /api/v1/departments': READERS,
    'post /api/v1/departments': ['MASTER_DATA'],
    'put /api/v1/departments/{id}': ['MASTER_DATA'],
    'put /api/v1/departments/{id}/active': ['MASTER_DATA'],
    'get /api/v1/locations': READERS,
    'post /api/v1/locations': ['MASTER_DATA'],
    'put /api/v1/locations/{id}': ['MASTER_DATA'],
    'put /api/v1/locations/{id}/active': ['MASTER_DATA'],
    'get /api/v1/warehouses': READERS,
    'post /api/v1/warehouses': ['MASTER_DATA'],
    'put /api/v1/warehouses/{id}': ['MASTER_DATA'],
    'put /api/v1/warehouses/{id}/active': ['MASTER_DATA'],
    'get /api/v1/business-units/readable': READERS,
    'get /api/v1/currencies': READERS,
    'post /api/v1/currencies': ['MASTER_DATA'],
    'put /api/v1/currencies/{id}': ['MASTER_DATA'],
    'put /api/v1/currencies/{id}/active': ['MASTER_DATA'],
    'get /api/v1/item-categories': READERS,
    'post /api/v1/item-categories': ['MASTER_DATA'],
    'put /api/v1/item-categories/{id}': ['MASTER_DATA'],
    'put /api/v1/item-categories/{id}/active': ['MASTER_DATA'],
    'get /api/v1/item-requests': READERS,
    'post /api/v1/item-requests': BUSINESS_ROLES,
    'get /api/v1/item-requests/{id}': READERS,
    'put /api/v1/item-requests/{id}': BUSINESS_ROLES,
    'post /api/v1/item-requests/{id}/create-item': ['MASTER_DATA'],
    'post /api/v1/item-requests/{id}/submit': BUSINESS_ROLES,
    'post /api/v1/item-requests/{id}/withdraw': BUSINESS_ROLES,
    'get /api/v1/items': READERS,
    'post /api/v1/items': ['MASTER_DATA'],
    'put /api/v1/items/{id}': ['MASTER_DATA'],
    'put /api/v1/items/{id}/active': ['MASTER_DATA'],
    'get /api/v1/item-types': READERS,
    'post /api/v1/item-types': ['MASTER_DATA'],
    'put /api/v1/item-types/{id}': ['MASTER_DATA'],
    'put /api/v1/item-types/{id}/active': ['MASTER_DATA'],
    'get /api/v1/payment-terms': READERS,
    'post /api/v1/payment-terms': ['MASTER_DATA'],
    'put /api/v1/payment-terms/{id}': ['MASTER_DATA'],
    'put /api/v1/payment-terms/{id}/active': ['MASTER_DATA'],
    'get /api/v1/reason-codes': READERS,
    'post /api/v1/reason-codes': ['MASTER_DATA'],
    'put /api/v1/reason-codes/{id}': ['MASTER_DATA'],
    'put /api/v1/reason-codes/{id}/active': ['MASTER_DATA'],
    'get /api/v1/uom-conversions': READERS,
    'post /api/v1/uom-conversions': ['MASTER_DATA'],
    'put /api/v1/uom-conversions/{id}': ['MASTER_DATA'],
    'put /api/v1/uom-conversions/{id}/active': ['MASTER_DATA'],
    'get /api/v1/uoms': READERS,
    'post /api/v1/uoms': ['MASTER_DATA'],
    'put /api/v1/uoms/{id}': ['MASTER_DATA'],
    'put /api/v1/uoms/{id}/active': ['MASTER_DATA'],
    'get /api/v1/vendors': READERS,
    'post /api/v1/vendors': ['MASTER_DATA'],
    'put /api/v1/vendors/{id}': ['MASTER_DATA'],
    'put /api/v1/vendors/{id}/active': ['MASTER_DATA'],
    'get /api/v1/accounts': FINANCE_READERS,
    'post /api/v1/accounts': ['FINANCE'],
    'put /api/v1/accounts/{id}': ['FINANCE'],
    'put /api/v1/accounts/{id}/active': ['FINANCE'],
    'get /api/v1/fiscal-periods': FINANCE_READERS,
    'post /api/v1/fiscal-periods': ['FINANCE'],
    'post /api/v1/fiscal-periods/{id}/close': ['FINANCE'],
    'post /api/v1/fiscal-periods/{id}/reopen': ['FINANCE'],
    'get /api/v1/journals': FINANCE_READERS,
    'get /api/v1/journals/{id}': FINANCE_READERS,
    'get /api/v1/posting-rules': FINANCE_READERS,
    'post /api/v1/posting-rules': ['FINANCE'],
    'put /api/v1/posting-rules/{id}': ['FINANCE'],
    'put /api/v1/posting-rules/{id}/active': ['FINANCE'],
    'get /api/v1/lots': ROLE_CODES,
    'get /api/v1/lots/{id}': ROLE_CODES,
    'post /api/v1/lots/{id}/status': ['QC_SUPERVISOR'],
    'get /api/v1/qc-specs': QC_READERS,
    'post /api/v1/qc-specs': ['QC_SUPERVISOR'],
    'get /api/v1/qc-specs/{id}': QC_READERS,
    'get /api/v1/inspections': QC_READERS,
    'get /api/v1/lots/{id}/inspections': QC_READERS,
    'post /api/v1/lots/{id}/inspections': ['QC'],
    'post /api/v1/inspections/{id}/decide': ['QC_SUPERVISOR'],
    'get /api/v1/stock-balances': ROLE_CODES,
    'get /api/v1/stock-transactions': ROLE_CODES,
    'post /api/v1/stock-transactions': ['WAREHOUSE'],
    'post /api/v1/stock-transactions/{id}/reverse': ['WAREHOUSE'],
    'get /api/v1/stock-transfers': READERS,
    'post /api/v1/stock-transfers': TRANSFER_MAKERS,
    'get /api/v1/stock-transfers/destinations': TRANSFER_MAKERS,
    'get /api/v1/stock-transfers/{id}': READERS,
    'put /api/v1/stock-transfers/{id}': TRANSFER_MAKERS,
    'post /api/v1/stock-transfers/{id}/cancel': TRANSFER_MAKERS,
    'post /api/v1/stock-transfers/{id}/post': TRANSFER_MAKERS,
    'post /api/v1/stock-transfers/{id}/receive': ['WAREHOUSE'],
    'post /api/v1/stock-transfers/{id}/reserve': TRANSFER_MAKERS,
    'get /api/v1/departments/mine': READERS,
    'get /api/v1/issue-requests': GOODS_READERS,
    'post /api/v1/issue-requests': ['DEPT_USER', 'DEPT_SUPERVISOR'],
    'get /api/v1/issue-requests/{id}': GOODS_READERS,
    'put /api/v1/issue-requests/{id}': ['DEPT_USER', 'DEPT_SUPERVISOR'],
    'post /api/v1/issue-requests/{id}/close': GOODS_READERS_ACTIVE,
    'post /api/v1/issue-requests/{id}/issue': ['WAREHOUSE'],
    'post /api/v1/issue-requests/{id}/return-old-part': ['WAREHOUSE'],
    'post /api/v1/issue-requests/{id}/reverse-issue': ['WAREHOUSE'],
    'post /api/v1/issue-requests/{id}/submit': ['DEPT_USER', 'DEPT_SUPERVISOR'],
    'post /api/v1/issue-requests/{id}/withdraw': ['DEPT_USER', 'DEPT_SUPERVISOR'],
    'get /api/v1/tool-loans': GOODS_READERS,
    'post /api/v1/tool-loans': ['DEPT_USER', 'DEPT_SUPERVISOR'],
    'get /api/v1/tool-loans/{id}': GOODS_READERS,
    'put /api/v1/tool-loans/{id}': ['DEPT_USER', 'DEPT_SUPERVISOR'],
    'post /api/v1/tool-loans/{id}/cancel': GOODS_READERS_ACTIVE,
    'post /api/v1/tool-loans/{id}/lend': ['WAREHOUSE'],
    'post /api/v1/tool-loans/{id}/return': ['WAREHOUSE'],
    'post /api/v1/tool-loans/{id}/submit': ['DEPT_USER', 'DEPT_SUPERVISOR'],
    'post /api/v1/tool-loans/{id}/withdraw': ['DEPT_USER', 'DEPT_SUPERVISOR'],
    'get /api/v1/aval-conversions': ROLE_CODES,
    'post /api/v1/aval-conversions': ['WAREHOUSE'],
    'get /api/v1/stock-counts': COUNT_READERS,
    'post /api/v1/stock-counts': ['FINANCE'],
    'get /api/v1/stock-counts/{id}': COUNT_READERS,
    'post /api/v1/stock-counts/{id}/cancel': ['FINANCE'],
    'put /api/v1/stock-counts/{id}/lines': ['WAREHOUSE'],
    'post /api/v1/stock-counts/{id}/snapshot': ['PPIC'],
    'post /api/v1/stock-counts/{id}/submit': ['WAREHOUSE'],
    'post /api/v1/stock-counts/{id}/withdraw': ['WAREHOUSE'],
    'get /api/v1/purchase-requisitions': PR_READERS,
    'post /api/v1/purchase-requisitions': PR_REQUESTERS,
    'get /api/v1/purchase-requisitions/{id}': PR_READERS,
    'put /api/v1/purchase-requisitions/{id}': PR_REQUESTERS,
    'post /api/v1/purchase-requisitions/{id}/close': [...PR_REQUESTERS, 'PROCUREMENT'],
    'post /api/v1/purchase-requisitions/{id}/submit': PR_REQUESTERS,
    'post /api/v1/purchase-requisitions/{id}/withdraw': PR_REQUESTERS,
    'get /api/v1/rfqs': BUY_READERS,
    'post /api/v1/rfqs': ['PROCUREMENT'],
    'get /api/v1/rfqs/{id}': BUY_READERS,
    'put /api/v1/rfqs/{id}/quotations': ['PROCUREMENT'],
    'post /api/v1/rfqs/{id}/award': ['PROCUREMENT'],
    'post /api/v1/rfqs/{id}/cancel': ['PROCUREMENT'],
    'get /api/v1/purchase-orders': [...ORDER_READERS, 'PRODUCTION_MANAGER', 'PROJECT_MANAGER'],
    'post /api/v1/purchase-orders': ['PROCUREMENT'],
    'get /api/v1/purchase-orders/open-lines': ['PROCUREMENT'],
    'get /api/v1/purchase-orders/{id}': [...ORDER_READERS, 'PRODUCTION_MANAGER', 'PROJECT_MANAGER'],
    'post /api/v1/service-receipts': ['PRODUCTION_MANAGER', 'PROJECT_MANAGER'],
    'post /api/v1/service-receipts/{id}/cancel': ['PRODUCTION_MANAGER', 'PROJECT_MANAGER'],
    'put /api/v1/purchase-orders/{id}': ['PROCUREMENT'],
    'post /api/v1/purchase-orders/{id}/submit': ['PROCUREMENT'],
    'post /api/v1/purchase-orders/{id}/withdraw': ['PROCUREMENT'],
    'post /api/v1/purchase-orders/{id}/amend': ['PROCUREMENT'],
    'post /api/v1/purchase-orders/{id}/close': ['PROCUREMENT'],
    'get /api/v1/goods-receipts': ORDER_READERS,
    'post /api/v1/goods-receipts': ['WAREHOUSE'],
    'get /api/v1/goods-receipts/{id}': ORDER_READERS,
    'post /api/v1/goods-receipts/{id}/return': ['WAREHOUSE'],
    'post /api/v1/purchase-orders/{id}/cancel': ['PROCUREMENT'],
    'get /api/v1/work-centers': READERS,
    'post /api/v1/work-centers': ['MASTER_DATA'],
    'put /api/v1/work-centers/{id}': ['MASTER_DATA'],
    'put /api/v1/work-centers/{id}/active': ['MASTER_DATA'],
    'get /api/v1/work-orders': WORK_ORDER_READERS,
    'get /api/v1/work-orders/{id}': WORK_ORDER_READERS,
    'get /api/v1/work-orders/{id}/stock': ['WAREHOUSE'],
    'post /api/v1/work-orders': ['PROJECT_MANAGER'],
    'put /api/v1/work-orders/{id}': ['PROJECT_MANAGER'],
    'post /api/v1/work-orders/{id}/release': ['PROJECT_MANAGER'],
    'post /api/v1/work-orders/{id}/cancel': ['PROJECT_MANAGER'],
    'post /api/v1/work-orders/{id}/materials': ['PROJECT_MANAGER'],
    'post /api/v1/work-orders/{id}/complete': ['PROJECT_MANAGER'],
    'post /api/v1/work-orders/{id}/resume': ['PROJECT_MANAGER'],
    'post /api/v1/work-orders/{id}/issue': ['WAREHOUSE'],
    'post /api/v1/work-orders/{id}/return': ['WAREHOUSE'],
    'post /api/v1/work-orders/{id}/reports': ['PRODUCTION_OPERATOR', 'PROJECT_MANAGER'],
    'post /api/v1/work-orders/{id}/reports/cancel': ['PRODUCTION_OPERATOR', 'PROJECT_MANAGER'],
    'get /api/v1/projects/{id}/forecast': PROJECT_COST_READERS,
    'put /api/v1/projects/{id}/estimate': ['PROJECT_MANAGER'],
    'post /api/v1/projects/{id}/close': ['FINANCE'],
    'get /api/v1/projects/{id}/progress': PROJECT_COST_READERS,
    'put /api/v1/projects/{id}/contract-amounts': ['PROJECT_MANAGER'],
    'post /api/v1/projects/{id}/progress-claims': ['PROJECT_MANAGER'],
    'get /api/v1/progress-claims/{id}': PROJECT_COST_READERS,
    'put /api/v1/progress-claims/{id}': ['PROJECT_MANAGER'],
    'post /api/v1/progress-claims/{id}/submit': ['PROJECT_MANAGER'],
    'post /api/v1/progress-claims/{id}/withdraw': ['PROJECT_MANAGER'],
    'post /api/v1/progress-claims/{id}/cancel': ['PROJECT_MANAGER'],
    'post /api/v1/progress-claims/{id}/accept': ['PROJECT_MANAGER'],
    'post /api/v1/progress-claims/{id}/return': ['PROJECT_MANAGER'],
    'post /api/v1/progress-claims/{id}/evidence': ['PROJECT_MANAGER'],
    'post /api/v1/progress-claims/{id}/evidence/{evidenceId}/remove': ['PROJECT_MANAGER'],
    'get /api/v1/progress-claims/{id}/evidence/{evidenceId}': PROJECT_COST_READERS,
    'get /api/v1/tax-rates': ['FINANCE', 'DIRECTOR', 'AUDITOR'],
    'post /api/v1/tax-rates': ['FINANCE'],
    'put /api/v1/tax-rates/{id}': ['FINANCE'],
    'put /api/v1/tax-rates/{id}/active': ['FINANCE'],
    'get /api/v1/bank-accounts': ['FINANCE', 'DIRECTOR', 'AUDITOR'],
    'post /api/v1/bank-accounts': ['FINANCE'],
    'put /api/v1/bank-accounts/{id}': ['FINANCE'],
    'put /api/v1/bank-accounts/{id}/active': ['FINANCE'],
    'get /api/v1/payable-invoices': PAYABLE_READERS,
    'get /api/v1/vendor-advances': PAYABLE_READERS,
    'get /api/v1/vendor-payments': PAYABLE_READERS,
    'get /api/v1/vendor-payments/{id}': PAYABLE_READERS,
    'post /api/v1/vendor-payments': ['FINANCE'],
    'put /api/v1/vendor-payments/{id}': ['FINANCE'],
    'post /api/v1/vendor-payments/{id}/submit': ['FINANCE'],
    'post /api/v1/vendor-payments/{id}/withdraw': ['FINANCE'],
    'post /api/v1/vendor-payments/{id}/pay': ['FINANCE'],
    'post /api/v1/vendor-payments/{id}/cancel': ['FINANCE'],
    'post /api/v1/vendor-invoices/{id}/advances': ['FINANCE'],
    'post /api/v1/vendor-invoices/{id}/advances/{applicationId}/cancel': ['FINANCE'],
    'get /api/v1/billable-documents': RECEIVABLE_READERS,
    'get /api/v1/bank-accounts/{id}/reconciliation': ['FINANCE', 'DIRECTOR', 'AUDITOR'],
    'get /api/v1/bank-accounts/{id}/matches': ['FINANCE', 'DIRECTOR', 'AUDITOR'],
    'post /api/v1/bank-accounts/{id}/statements': ['FINANCE'],
    'post /api/v1/bank-accounts/{id}/matches': ['FINANCE'],
    'post /api/v1/bank-accounts/{id}/matches/auto': ['FINANCE'],
    'post /api/v1/bank-matches/{id}/cancel': ['FINANCE'],
    'get /api/v1/fiscal-periods/{id}/closing': ['FINANCE', 'DIRECTOR', 'AUDITOR'],
    'post /api/v1/fiscal-periods/{id}/withdraw-reopen': ['FINANCE'],
    'get /api/v1/fiscal-periods/{id}/month-end': ['FINANCE', 'DIRECTOR', 'AUDITOR'],
    'post /api/v1/fiscal-periods/{id}/month-end': ['FINANCE'],
    'get /api/v1/financial-statements/{key}': ['FINANCE', 'DIRECTOR', 'AUDITOR'],
    'get /api/v1/financial-statements/{key}/export': ['FINANCE', 'DIRECTOR', 'AUDITOR'],
    'get /api/v1/general-ledger': ['FINANCE', 'DIRECTOR', 'AUDITOR'],
    'get /api/v1/manual-journals': ['FINANCE', 'DIRECTOR', 'AUDITOR'],
    'get /api/v1/manual-journals/{id}': ['FINANCE', 'DIRECTOR', 'AUDITOR'],
    'get /api/v1/manual-journals/accounts': ['FINANCE', 'DIRECTOR', 'AUDITOR'],
    'post /api/v1/manual-journals': ['FINANCE'],
    'put /api/v1/manual-journals/{id}': ['FINANCE'],
    'post /api/v1/manual-journals/{id}/submit': ['FINANCE'],
    'post /api/v1/manual-journals/{id}/withdraw': ['FINANCE'],
    'post /api/v1/manual-journals/{id}/cancel': ['FINANCE'],
    'get /api/v1/customer-returns': RETURN_READERS,
    'get /api/v1/customer-returns/{id}': RETURN_READERS,
    'post /api/v1/customer-returns': ['WAREHOUSE'],
    'get /api/v1/credit-notes': RECEIVABLE_READERS,
    'get /api/v1/credit-notes/{id}': RECEIVABLE_READERS,
    'post /api/v1/credit-notes': ['FINANCE'],
    'post /api/v1/credit-notes/{id}/withdraw': ['FINANCE'],
    'post /api/v1/credit-notes/{id}/cancel': ['FINANCE'],
    'get /api/v1/receivable-invoices': RECEIVABLE_READERS,
    'get /api/v1/customer-receipts': RECEIVABLE_READERS,
    'get /api/v1/customer-receipts/{id}': RECEIVABLE_READERS,
    'post /api/v1/customer-receipts': ['FINANCE'],
    'post /api/v1/customer-receipts/{id}/allocations': ['FINANCE'],
    'post /api/v1/customer-receipts/{id}/allocations/{allocationId}/cancel': ['FINANCE'],
    'post /api/v1/customer-receipts/{id}/cancel': ['FINANCE'],
    'get /api/v1/customer-invoices': RECEIVABLE_READERS,
    'get /api/v1/customer-invoices/{id}': RECEIVABLE_READERS,
    'post /api/v1/customer-invoices': ['FINANCE'],
    'put /api/v1/customer-invoices/{id}': ['FINANCE'],
    'post /api/v1/customer-invoices/{id}/cancel': ['FINANCE'],
    'get /api/v1/unbilled-receipts': PAYABLE_READERS,
    'get /api/v1/vendor-invoices': PAYABLE_READERS,
    'get /api/v1/vendor-invoices/{id}': PAYABLE_READERS,
    'post /api/v1/vendor-invoices': ['FINANCE'],
    'put /api/v1/vendor-invoices/{id}': ['FINANCE'],
    'post /api/v1/vendor-invoices/{id}/submit': ['FINANCE'],
    'post /api/v1/vendor-invoices/{id}/withdraw': ['FINANCE'],
    'post /api/v1/vendor-invoices/{id}/cancel': ['FINANCE'],
    'get /api/v1/projects': PROJECT_READERS,
    'get /api/v1/projects/sources': ['PROJECT_MANAGER'],
    'get /api/v1/projects/{id}': PROJECT_READERS,
    'get /api/v1/projects/{id}/cost-control': PROJECT_COST_READERS,
    'post /api/v1/projects': ['PROJECT_MANAGER'],
    'put /api/v1/projects/{id}': ['PROJECT_MANAGER'],
    'post /api/v1/projects/{id}/cancel': ['PROJECT_MANAGER'],
    'post /api/v1/projects/{id}/wbs': ['PROJECT_MANAGER'],
    'put /api/v1/projects/{id}/wbs/{wbsId}': ['PROJECT_MANAGER'],
    'post /api/v1/projects/{id}/wbs/{wbsId}/remove': ['PROJECT_MANAGER'],
    'put /api/v1/projects/{id}/boq': ['PROJECT_MANAGER'],
    'post /api/v1/projects/{id}/budgets': ['PROJECT_MANAGER'],
    'get /api/v1/project-budgets/{id}': PROJECT_COST_READERS,
    'put /api/v1/project-budgets/{id}': ['PROJECT_MANAGER'],
    'post /api/v1/project-budgets/{id}/submit': ['PROJECT_MANAGER'],
    'post /api/v1/project-budgets/{id}/withdraw': ['PROJECT_MANAGER'],
    'get /api/v1/standard-costs': FINANCE_READERS,
    'post /api/v1/standard-costs': ['FINANCE'],
    'get /api/v1/work-rates': FINANCE_READERS,
    'post /api/v1/work-rates': ['FINANCE'],
    'get /api/v1/recipes': RECIPE_READERS,
    'post /api/v1/recipes': ['PPIC', 'PRODUCTION_MANAGER'],
    'get /api/v1/recipe-versions/{id}': RECIPE_READERS,
    'put /api/v1/recipe-versions/{id}': ['PPIC', 'PRODUCTION_MANAGER'],
    'post /api/v1/recipe-versions/{id}/submit': ['PPIC', 'PRODUCTION_MANAGER'],
    'post /api/v1/recipe-versions/{id}/withdraw': ['PPIC', 'PRODUCTION_MANAGER'],
    'post /api/v1/recipe-versions/{id}/revise': ['PPIC', 'PRODUCTION_MANAGER'],
    'post /api/v1/recipe-versions/{id}/retire': ['PRODUCTION_MANAGER'],
    'get /api/v1/inquiries': INQUIRY_READERS,
    'post /api/v1/inquiries': ['SALES'],
    'get /api/v1/inquiries/{id}': INQUIRY_READERS,
    'put /api/v1/inquiries/{id}': ['SALES'],
    'post /api/v1/inquiries/{id}/close': ['SALES'],
    'post /api/v1/estimates': ['SALES', 'FINANCE'],
    'get /api/v1/estimates/materials': ['SALES', 'FINANCE'],
    'get /api/v1/estimates/{id}': MARGIN_READERS,
    'get /api/v1/quotations': MARGIN_READERS,
    'post /api/v1/quotations': ['SALES'],
    'get /api/v1/quotations/{id}': MARGIN_READERS,
    'put /api/v1/quotations/{id}': ['SALES'],
    'post /api/v1/quotations/{id}/submit': ['SALES'],
    'post /api/v1/quotations/{id}/withdraw': ['SALES'],
    'post /api/v1/quotations/{id}/accept': ['SALES'],
    'post /api/v1/quotations/{id}/decline': ['SALES'],
    'post /api/v1/quotations/{id}/cancel': ['SALES'],
    'get /api/v1/price-agreements': PRICE_READERS,
    'post /api/v1/price-agreements': ['SALES', 'MASTER_DATA'],
    'get /api/v1/price-agreements/current': PRICE_READERS,
    'get /api/v1/price-agreements/{id}': PRICE_READERS,
    'put /api/v1/price-agreements/{id}': ['SALES', 'MASTER_DATA'],
    'post /api/v1/price-agreements/{id}/submit': ['SALES', 'MASTER_DATA'],
    'post /api/v1/price-agreements/{id}/withdraw': ['SALES', 'MASTER_DATA'],
    'post /api/v1/price-agreements/{id}/close': ['SALES', 'MASTER_DATA'],
    'get /api/v1/sales-orders': SO_READERS,
    'post /api/v1/sales-orders': ['SALES'],
    'get /api/v1/sales-orders/{id}': SO_READERS,
    'put /api/v1/sales-orders/{id}': ['SALES'],
    'post /api/v1/sales-orders/{id}/confirm': ['SALES'],
    'post /api/v1/sales-orders/{id}/cancel': ['SALES'],
    'post /api/v1/sales-orders/{id}/close-short': ['SALES'],
    'post /api/v1/sales-orders/{id}/withdraw-close': ['SALES'],
    'post /api/v1/sales-orders/{id}/close': ['SALES'],
    'get /api/v1/deliveries': SO_READERS,
    'post /api/v1/deliveries': ['WAREHOUSE'],
    'get /api/v1/deliveries/{id}': SO_READERS,
    'get /api/v1/deliveries/deliverable/{orderId}': ['WAREHOUSE'],
    'post /api/v1/deliveries/{id}/cancel': ['WAREHOUSE'],
    'post /api/v1/deliveries/{id}/ship': ['WAREHOUSE'],
    'post /api/v1/deliveries/{id}/confirm': ['SALES'],
    'get /api/v1/jobs': JOB_READERS,
    'post /api/v1/jobs': ['SALES', 'PPIC'],
    'get /api/v1/jobs/{id}': JOB_READERS,
    'put /api/v1/jobs/{id}': ['SALES', 'PPIC'],
    'post /api/v1/jobs/{id}/submit': ['SALES', 'PPIC'],
    'post /api/v1/jobs/{id}/withdraw': ['SALES', 'PPIC'],
    'post /api/v1/jobs/{id}/cancel': ['SALES', 'PPIC'],
    'get /api/v1/jobs/{id}/materials': JOB_READERS,
    'post /api/v1/jobs/{id}/materials/reserve': ['PPIC', 'WAREHOUSE'],
    'post /api/v1/jobs/{id}/materials/release': ['PPIC', 'WAREHOUSE'],
    'post /api/v1/jobs/{id}/materials/stage': ['WAREHOUSE'],
    'post /api/v1/jobs/{id}/materials/unstage': ['WAREHOUSE'],
    'post /api/v1/jobs/{id}/materials/issue': ['PRODUCTION_OPERATOR'],
    'post /api/v1/jobs/{id}/materials/return': ['PRODUCTION_OPERATOR'],
    'post /api/v1/jobs/{id}/additions': ['PPIC', 'PRODUCTION_OPERATOR'],
    'get /api/v1/jobs/{id}/production': JOB_READERS,
    'post /api/v1/jobs/{id}/reports': ['PRODUCTION_OPERATOR'],
    'post /api/v1/production-reports/{id}/cancel': ['PRODUCTION_OPERATOR'],
    'post /api/v1/jobs/{id}/outputs': ['WAREHOUSE'],
    'post /api/v1/jobs/{id}/outputs/cancel': ['WAREHOUSE'],
    'post /api/v1/jobs/{id}/complete': ['PPIC', 'PRODUCTION_MANAGER'],
    'get /api/v1/jobs/{id}/cost': FINANCE_READERS,
    'post /api/v1/jobs/{id}/close': ['FINANCE'],
    'post /api/v1/jobs/{id}/reopen': ['FINANCE'],
    'post /api/v1/jobs/{id}/reopen/withdraw': ['FINANCE'],
    'post /api/v1/jobs/{id}/resume': ['PPIC', 'PRODUCTION_MANAGER'],
    'get /api/v1/material-additions/{id}': JOB_READERS,
    'post /api/v1/material-additions/{id}/withdraw': ['PPIC', 'PRODUCTION_OPERATOR'],
    'get /api/v1/reports': READERS,
    'get /api/v1/reports/{key}': READERS,
    'get /api/v1/reports/{key}/export': [
      'PROCUREMENT',
      'WAREHOUSE',
      'PPIC',
      'FINANCE',
      'DIRECTOR',
      'AUDITOR',
    ],
    'get /api/v1/users': ['SYSTEM_ADMIN', 'AUDITOR'],
    'post /api/v1/users': ['SYSTEM_ADMIN'],
    'get /api/v1/users/form-options': ['SYSTEM_ADMIN'],
    'put /api/v1/users/{id}': ['SYSTEM_ADMIN'],
    'post /api/v1/users/{id}/activate': ['SYSTEM_ADMIN'],
    'post /api/v1/users/{id}/deactivate': ['SYSTEM_ADMIN'],
    'post /api/v1/users/{id}/reset-password': ['SYSTEM_ADMIN'],
  };
  const OWN_ACCOUNT_OR_PUBLIC = /\/(auth|health)\//;

  const endpoints = () =>
    Object.entries(createOpenApiDocument(app).paths)
      .flatMap(([path, methods]) => Object.keys(methods).map((method) => `${method} ${path}`))
      .filter((endpoint) => !OWN_ACCOUNT_OR_PUBLIC.test(endpoint));

  it('setiap endpoint punya daftar role', () => {
    expect(endpoints().sort()).toEqual(Object.keys(ALLOWED).sort());
  });

  // Satu test per role, supaya waktunya tidak menumpuk saat endpoint bertambah.
  it.each(ROLE_CODES)('%s hanya bisa membuka endpoint yang mendaftarkannya', async (role) => {
    const { cookie } = await signedIn('penguji', [role]);
    const opened: string[] = [];
    for (const endpoint of endpoints()) {
      const [method, path] = endpoint.split(' ') as [Method, string];
      const target = path.replace('/api/v1/', '').replace('{id}', randomUUID());
      const { status, body } = await call(cookie, method, target, {});
      if (status !== 403 || body.code !== 'PERMISSION_DENIED') opened.push(endpoint);
    }
    const allowed = Object.keys(ALLOWED).filter((endpoint) => ALLOWED[endpoint]!.includes(role));
    expect(opened.sort()).toEqual(allowed.sort());
  });

  it('daftar role di database sama dengan di kode', async () => {
    const { rows } = await admin.query(
      `select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'user_role_code_ck'`,
    );
    const codes = [...rows[0].def.matchAll(/'([A-Z_]+)'/g)].map((match) => match[1]);
    expect(codes.sort()).toEqual([...ROLE_CODES].sort());
  });
});

describe('lingkup BU', () => {
  it.each<[RoleCode, ('PRT' | 'LEM')[], string[]]>([
    ['WAREHOUSE', ['LEM', 'PRT'], ['LEM', 'PRT']],
    ['WAREHOUSE', [], []],
    ['DIRECTOR', [], ['ENG', 'LEM', 'PRT']],
    ['AUDITOR', [], ['ENG', 'LEM', 'PRT']],
  ])('%s dengan penugasan %j membaca %j', async (role, assigned, expected) => {
    const { cookie } = await signedIn(
      'budi',
      [role],
      assigned.map((code) => bu[code]),
    );
    const { body } = await call(cookie, 'get', 'business-units/readable').expect(200);
    expect(body.map((unit: { code: string }) => unit.code)).toEqual(expected);
  });

  it('perubahan role dan BU langsung berlaku di sesi yang sedang berjalan', async () => {
    const budi = await signedIn('budi', ['WAREHOUSE'], [bu.PRT]);
    await call(root.cookie, 'put', `users/${budi.id}`, {
      displayName: 'Budi',
      roles: ['AUDITOR'],
      businessUnitIds: [],
      version: 1,
    }).expect(204);
    const { body } = await call(budi.cookie, 'get', 'business-units/readable').expect(200);
    expect(body).toHaveLength(3);
    await call(budi.cookie, 'get', 'users').expect(200);
  });
});

describe('kelola user', () => {
  it('user baru bisa login dengan password sementara dan wajib menggantinya', async () => {
    const { body } = await call(root.cookie, 'post', 'users', newUser).expect(201);
    const response = await call('', 'post', 'auth/login', {
      username: 'siti',
      password: body.temporaryPassword,
    }).expect(204);
    const cookie = response.get('Set-Cookie')![0]!.split(';')[0]!;
    const denied = await call(cookie, 'get', 'business-units/readable').expect(403);
    expect(denied.body.code).toBe('PASSWORD_CHANGE_REQUIRED');

    expect(await listed('SITI')).toMatchObject({
      username: 'siti',
      displayName: 'Siti Uji',
      active: true,
      roles: [{ code: 'WAREHOUSE', name: 'Gudang' }],
      businessUnits: [{ code: 'PRT' }],
    });
  });

  it('mencatat siapa mengubah apa, tanpa password', async () => {
    const { body } = await call(root.cookie, 'post', 'users', newUser).expect(201);
    const { id, version } = await listed('siti');
    await call(root.cookie, 'put', `users/${id}`, {
      displayName: 'Siti',
      roles: ['PPIC'],
      businessUnitIds: [bu.LEM],
      version,
    }).expect(204);

    const { rows } = await admin.query(
      `select action, actor_user_id, entity_id, details, ip from audit.event order by id`,
    );
    expect(rows).toMatchObject([
      { action: 'user.created', actor_user_id: root.id, entity_id: id },
      {
        action: 'user.updated',
        actor_user_id: root.id,
        entity_id: id,
        details: {
          before: { roles: ['WAREHOUSE'], businessUnitIds: [bu.PRT] },
          after: { roles: ['PPIC'], businessUnitIds: [bu.LEM] },
        },
      },
    ]);
    expect(rows[0].ip).toBeTruthy();
    expect(JSON.stringify(rows)).not.toContain(body.temporaryPassword);
  });

  it('menolak username yang sudah dipakai, juga bila dibuat bersamaan', async () => {
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => call(root.cookie, 'post', 'users', newUser)),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409, 409, 409, 409]);
  });

  it.each([
    ['admin digabung role lain', { roles: ['SYSTEM_ADMIN', 'FINANCE'] }],
    ['auditor digabung role lain', { roles: ['AUDITOR', 'FINANCE'] }],
    ['tanpa role', { roles: [] }],
    ['tanpa BU', { businessUnitIds: [] }],
    ['BU tidak dikenal', { businessUnitIds: [randomUUID()] }],
    ['role tidak dikenal', { roles: ['SUPERUSER'] }],
    ['username tidak sah', { username: 'si ti' }],
    ['field tambahan', { active: false }],
  ])('menolak data tidak sah: %s', async (_, change) => {
    await call(root.cookie, 'post', 'users', {
      ...newUser,
      businessUnitIds: [bu.PRT],
      ...change,
    }).expect(400);
    expect(await listed('siti')).toBeUndefined();
  });

  it('nonaktif dan reset password langsung mengakhiri sesi', async () => {
    const budi = await signedIn('budi', ['WAREHOUSE'], [bu.PRT]);
    await call(root.cookie, 'post', `users/${budi.id}/deactivate`, { version: 1 }).expect(204);
    await call(budi.cookie, 'get', 'auth/me').expect(401);
    await call(root.cookie, 'post', `users/${budi.id}/activate`, { version: 2 }).expect(204);
    await call(budi.cookie, 'get', 'auth/me').expect(401);

    const siti = await signedIn('siti', ['WAREHOUSE'], [bu.PRT]);
    await call(root.cookie, 'post', `users/${siti.id}/reset-password`, { version: 1 }).expect(200);
    await call(siti.cookie, 'get', 'auth/me').expect(401);
  });

  it('reset password membuka akun yang terkunci', async () => {
    const budi = await signedIn('budi', ['WAREHOUSE'], [bu.PRT]);
    await admin.query(
      `update core.app_user set failed_login_count = 5, locked_until = now() + interval '9 minutes'
        where id = $1`,
      [budi.id],
    );
    const { body } = await call(root.cookie, 'post', `users/${budi.id}/reset-password`, {
      version: 1,
    }).expect(200);
    await call('', 'post', 'auth/login', {
      username: 'budi',
      password: body.temporaryPassword,
    }).expect(204);
  });

  it('menolak perubahan dari data yang sudah usang', async () => {
    const budi = await signedIn('budi', ['WAREHOUSE'], [bu.PRT]);
    const responses = await Promise.all(
      ['PPIC', 'QC', 'SALES'].map((role) =>
        call(root.cookie, 'put', `users/${budi.id}`, {
          displayName: 'Budi',
          roles: [role],
          businessUnitIds: [bu.PRT],
          version: 1,
        }),
      ),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([204, 409, 409]);
    expect((await listed('budi')).roles).toHaveLength(1);
  });

  it('user yang mengganti password sendiri tidak menggagalkan perubahan oleh admin', async () => {
    const budi = await signedIn('budi', ['WAREHOUSE'], [bu.PRT]);
    await call(budi.cookie, 'post', 'auth/change-password', {
      currentPassword: 'kopi pagi di gudang',
      newPassword: 'teh sore di kantor',
    }).expect(204);
    await call(root.cookie, 'put', `users/${budi.id}`, {
      displayName: 'Budi',
      roles: ['PPIC'],
      businessUnitIds: [bu.PRT],
      version: 1,
    }).expect(204);
  });

  it('admin tidak bisa mengubah akunnya sendiri', async () => {
    const change = { displayName: 'x', roles: ['DIRECTOR'], businessUnitIds: [], version: 1 };
    for (const [method, path, body] of [
      ['put', `users/${root.id}`, change],
      ['post', `users/${root.id}/deactivate`, { version: 1 }],
      ['post', `users/${root.id}/reset-password`, { version: 1 }],
    ] as const) {
      const response = await call(root.cookie, method, path, body).expect(403);
      expect(response.body.code).toBe('OWN_ACCOUNT');
    }
  });

  it('dua admin yang saling menonaktifkan tetap menyisakan satu admin aktif', async () => {
    for (let round = 0; round < 5; round++) {
      await admin.query('truncate audit.event, core.session, core.app_user cascade');
      const [first, second] = [
        await signedIn('admin-1', ['SYSTEM_ADMIN']),
        await signedIn('admin-2', ['SYSTEM_ADMIN']),
      ];
      await Promise.all([
        call(first.cookie, 'post', `users/${second.id}/deactivate`, { version: 1 }),
        call(second.cookie, 'post', `users/${first.id}/deactivate`, { version: 1 }),
      ]);
      const { rows } = await admin.query('select username from core.app_user where active');
      expect(rows).toHaveLength(1);
    }
  });

  it('daftar dibagi per halaman dan menampilkan jumlah semuanya', async () => {
    for (const name of ['ani', 'budi', 'cici']) await signedIn(name, ['DIRECTOR']);
    const { body } = await call(root.cookie, 'get', 'users?page=2&pageSize=2').expect(200);
    expect(body.total).toBe(4);
    expect(body.items.map((user: { username: string }) => user.username)).toEqual(['cici', 'root']);
    await call(root.cookie, 'get', 'users?pageSize=1000').expect(400);
    await call(root.cookie, 'get', 'users?page=0').expect(400);
  });
});

describe('departemen user', () => {
  const department = async (code: string, unit: string | null) =>
    (
      await admin.query<{ id: string }>(
        `insert into mdm.department (organization_id, code, name, business_unit_id)
         values ($1, $2, $2, $3) on conflict (organization_id, code) do update set name = $2
         returning id`,
        [organizationId, code, unit],
      )
    ).rows[0]!.id;
  const save = (username: string, roles: RoleCode[], departmentIds: string[]) =>
    call(root.cookie, 'post', 'users', {
      username,
      displayName: username,
      roles,
      businessUnitIds: [bu.PRT],
      departmentIds,
    });

  it('harus di BU user, dan satu departemen hanya punya satu supervisor aktif', async () => {
    const [prod, shared, lem] = [
      await department('PROD', bu.PRT),
      await department('UMUM', null),
      await department('LEMPROD', bu.LEM),
    ];
    expect((await save('dewi', ['DEPT_USER'], [lem])).body.code).toBe('DEPARTMENT_INVALID');
    expect((await save('dewi', ['DEPT_USER'], [prod, shared])).status).toBe(201);
    expect((await listed('dewi')).departments).toMatchObject([{ code: 'PROD' }, { code: 'UMUM' }]);

    const results = await Promise.all(
      ['spv1', 'spv2'].map((name) => save(name, ['DEPT_SUPERVISOR'], [prod])),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
    const [first] = (await call(root.cookie, 'get', 'users?search=spv')).body.items;
    const toggle = (user: { id: string }, action: string, version: number) =>
      call(root.cookie, 'post', `users/${user.id}/${action}`, { version });
    await toggle(first, 'deactivate', 1).expect(204);
    await save('spv3', ['DEPT_SUPERVISOR'], [prod]).expect(201);
    expect((await toggle(first, 'activate', 2)).body.code).toBe('SUPERVISOR_EXISTS');
  });
});
