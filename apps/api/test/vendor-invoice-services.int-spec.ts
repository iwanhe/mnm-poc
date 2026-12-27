import { beforeEach, describe, expect, it } from 'vitest';
import { billing } from './support/billing.ts';
import { engineering } from './support/projects.ts';
import { selling } from './support/sales.ts';
import { DAY, stockFixture } from './support/stock-fixture.ts';
import type { SignedInUser } from './support/test-users.ts';

const f = stockFixture();
const s = selling(f);
const e = engineering(f, s);
const b = billing(f);
const { http, item, other, users, dept, bu } = f;
const { as, get, make, command, ok } = s;
const { tax, body, create, detail, act, accrued } = b;

let proc: SignedInUser;
let spv: SignedInUser;

/** Jasa yang sudah diterima dari PR ini; hasilnya id penerimaannya. */
const served = async (pr: string, supervisor: SignedInUser, manager: SignedInUser) => {
  await ok(f.approve(pr, supervisor));
  const { lines } = await get(`purchase-requisitions/${pr}`, proc);
  const order = await make(
    'purchase-orders',
    {
      vendorId: other.vendor,
      paymentTermId: other.term,
      expectedDate: '2099-01-01',
      vendorReason: 'Langganan',
      notes: null,
      lines: [{ requisitionLineId: lines[0].id, qty: '100', unitPrice: '1000' }],
    },
    proc,
  );
  await ok(command(`purchase-orders/${order}`, 'submit', {}, proc));
  await ok(f.approve(order, users.fina));
  const { version, lines: ordered } = await get(`purchase-orders/${order}`, proc);
  const receipt = await make(
    'service-receipts',
    {
      orderId: order,
      version,
      orderLineId: ordered[0].id,
      receiptDate: DAY,
      reference: 'BA-1',
      qty: '100',
    },
    manager,
  );
  return { order, receipt };
};
const posted = async (receiptId: string, unitPrice: string, more: object = {}) => {
  const { id } = (await create(body([{ receiptId, qty: '100', unitPrice }], more))).body;
  await ok(act(id, 'submit'));
  await ok(f.approve(id, b.as.fini));
  return id as string;
};

beforeEach(async () => {
  proc = await f.user('proc', ['PROCUREMENT'], ['PRT', 'ENG']);
  spv = await f.user('supri', ['DEPT_SUPERVISOR'], ['PRT']);
});

describe('selisih faktur jasa', () => {
  it('menjadi biaya Job yang masih berjalan, dengan PPh dipotong dari jasanya', async () => {
    await f.join(spv, 'PRT');
    await f.join(as.ppic, 'PRT');
    await s.boxRecipes();
    const job = await make('jobs', s.jobBody({ itemId: item.BOX }), as.ppic);
    await s.approveJob(job);
    const pr = await make(
      'purchase-requisitions',
      {
        departmentId: dept.PRT,
        warehouseId: other['WH-PRT'],
        needDate: '2099-01-01',
        purpose: 'Laminasi',
        jobId: job,
        lines: [{ itemId: item.JASA, qty: '100', estPrice: '1000', notes: null }],
      },
      as.ppic,
    );
    await ok(command(`purchase-requisitions/${pr}`, 'submit', {}, as.ppic));
    const { order, receipt } = await served(pr, spv, as.mgr);
    const id = await posted(receipt, '1100', { withholdingRateId: tax.PPH23 });
    expect(await f.balanceOf('WIP', job)).toBe('110000');
    expect(await f.balanceOf('UTANG')).toBe('-107800');
    expect(await accrued()).toEqual([0, 0]);
    const cost = () =>
      f.number(`select sum(amount)::float8::text as n from reporting.job_cost where job_id = $1`, [
        job,
      ]);
    expect(await cost()).toBe('110000');
    const back = async () =>
      http(as.mgr, 'post', `service-receipts/${receipt}/cancel`, {
        version: (await get(`purchase-orders/${order}`, proc)).version,
        reason: 'Salah',
      });
    expect((await back()).body.code).toBe('ALREADY_BILLED');
    await ok(act(id, 'cancel', { reason: 'Salah harga' }));
    expect(await f.balanceOf('WIP', job)).toBe('100000');
    expect(await cost()).toBe('100000');
    await ok(back());
    // Draft atas penerimaan yang dibatalkan tidak bisa dibukukan.
    expect((await detail(id)).status).toBe('CANCELLED');
  });

  it('menjadi biaya proyek sebatas anggarannya, atau beban bila proyeknya ditutup', async () => {
    await e.budget([['Potong', 'SUBCON', '110000']]);
    const submit = async () => {
      const pr = await e.requisition('Potong', [['JASA', '100', '1000']]);
      await ok(command(`purchase-requisitions/${pr}`, 'submit', {}, e.team.pima));
      return served(pr, e.team.spv, e.team.pima);
    };
    const { receipt } = await submit();
    const more = { businessUnitId: bu.ENG };
    const { id } = (
      await create(body([{ receiptId: receipt, qty: '100', unitPrice: '1101' }], more))
    ).body;
    await ok(act(id, 'submit'));
    expect((await f.approve(id, b.as.fini)).body.code).toBe('BUDGET_EXCEEDED');
    await ok(http(users.fina, 'post', `vendor-invoices/${id}/withdraw`));
    await ok(act(id, 'cancel', { reason: 'Diperbaiki' }));
    const paid = await posted(receipt, '1100', more);
    expect(await e.control('Potong', 'SUBCON')).toEqual([110000, 0, 0, 110000, 0]);
    const { blockers } = await get(`projects/${e.state.project}/forecast`, e.team.pima);
    expect(blockers.join()).not.toContain('buku besar');

    await f.query(`update engineering.project set status = 'CLOSED'`);
    expect((await act(paid, 'cancel', { reason: 'Telat' })).body.code).toBe('PROJECT_CLOSED');
    await f.query(`update engineering.project set status = 'ACTIVE'`);
    await ok(act(paid, 'cancel', { reason: 'Uji' }));
    await f.query(`update engineering.project set status = 'CLOSED'`);
    await posted(receipt, '1100', { ...more, vendorInvoiceNo: 'B' });
    expect(await f.balanceOf('SELISIH')).toBe('10000');
    expect(await f.balanceOf('PROYEK')).toBe('100000');
  });
});
