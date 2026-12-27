import { setTimeout as sleep } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { invoicing } from './support/invoicing.ts';
import { selling } from './support/sales.ts';
import { DAY, stockFixture, YEAR } from './support/stock-fixture.ts';

const f = stockFixture();
const s = selling(f);
const i = invoicing(f, s);
const { http, users, other, balanceOf } = f;
const { as, get, ok } = s;

const code = async (content: object) => (await i.create(content)).body.code;

describe('faktur surat jalan', () => {
  it('memindahkan yang belum ditagih menjadi piutang, dengan PPN keluaran', async () => {
    const [one, two] = [await i.delivered('100'), await i.delivered('50', '40')];
    expect(await i.billable()).toMatchObject([
      { kind: 'DELIVERY', id: one, amount: '40000.00', billableFrom: DAY, reference: 'PO-1' },
      { id: two, amount: '16000.00', paymentTermId: other.term },
    ]);
    const id = await i.invoice('DELIVERY', [one, two], { vatRateId: i.tax.out });
    const year = String(new Date().getFullYear()).slice(2);
    expect(await i.detail(id)).toMatchObject({
      // Pola FPM: tahun, PT, jenis faktur, tipe penjualan, nomor urut.
      invoiceNo: `${year}3510100001`,
      status: 'POSTED',
      invoiceDate: DAY,
      dueDate: `${YEAR}-04-09`,
      netAmount: '56000.00',
      vat: { pct: '11', amount: '6160.00' },
      totalAmount: '62160.00',
      outstanding: '62160.00',
      project: null,
      lines: [
        { source: { id: one }, qty: '100', unitPrice: '400', amount: '40000.00' },
        { source: { id: two }, qty: '40', amount: '16000.00' },
      ],
      commands: ['update', 'credit', 'cancel'],
    });
    expect(await i.billable()).toEqual([]);
    expect(await balanceOf('BELUMTAGIH')).toBe('0');
    expect(await balanceOf('PPNK')).toBe('-6160');
    expect(await i.receivables()).toEqual([62160, 62160]);
    expect(await code(i.body('DELIVERY', [one]))).toBe('NOT_BILLABLE');

    // Dibatalkan: jurnalnya dibalik, dan surat jalannya bisa difaktur lagi.
    await ok(i.cancel(id));
    expect(await i.detail(id)).toMatchObject({
      status: 'CANCELLED',
      outstanding: null,
      commands: [],
    });
    expect(await balanceOf('BELUMTAGIH')).toBe('56000');
    expect(await balanceOf('PPNK')).toBe('0');
    expect(await i.receivables()).toEqual([0, 0]);
    expect((await i.cancel(id)).body.code).toBe('WRONG_STATUS');
    const again = await i.invoice('DELIVERY', [one]);
    expect(await i.receivables()).toEqual([40000, 40000]);
    // Yang terbaru di atas.
    expect((await get('customer-invoices', users.fina)).items).toMatchObject([
      { id: again },
      { id },
    ]);
  });

  it('memakai akun yang didebit saat dikirim, walau aturannya sudah berubah', async () => {
    const one = await i.delivered('10');
    const account = await f.insert('finance.account', { code: 'BARU', name: 'B', type: 'ASSET' });
    await f.query(`update finance.posting_rule set account_id = $1 where purpose = 'UNBILLED'`, [
      account,
    ]);
    await i.invoice('DELIVERY', [one]);
    expect(await balanceOf('BELUMTAGIH')).toBe('0');
    expect(await balanceOf('BARU')).toBe('0');
  });

  it('isi dan haknya diperiksa', async () => {
    const one = await i.delivered('100');
    const body = (more: object = {}) => i.body('DELIVERY', [one], more);
    expect(await code(body({ invoiceDate: `${YEAR}-03-09` }))).toBe('NOT_DUE');
    expect(await code(body({ invoiceDate: '2099-01-01' }))).toBe('DATE_IN_FUTURE');
    expect(await code(i.body('PROGRESS', [one]))).toBe('NOT_BILLABLE');
    expect((await i.create(body({ sourceIds: [] }))).status).toBe(400);
    expect((await i.create(body({ sourceIds: [one, one] }))).status).toBe(400);
    expect(await code(body({ vatAmount: '1' }))).toBe('TAX_RATE_REQUIRED');
    expect(await code(body({ vatRateId: i.tax.out, vatAmount: '4501' }))).toBe('TAX_MISMATCH');
    await f.query(`update finance.tax_rate set kind = 'VAT_INPUT'`);
    expect(await code(body({ vatRateId: i.tax.out }))).toBe('TAX_RATE_INVALID');

    // Kiriman yang ditolak seluruhnya tidak ada yang ditagih.
    await i.delivered('10', '0');
    expect(await i.billable()).toHaveLength(1);

    const outsider = await f.user('fin-lem', ['FINANCE'], ['LEM']);
    expect(await i.billable(outsider)).toEqual([]);
    expect((await i.create(body(), outsider)).status).toBe(403);
    expect((await i.create(body(), as.sela)).status).toBe(403);
    const id = await i.invoice('DELIVERY', [one]);
    expect((await http(outsider, 'get', `customer-invoices/${id}`)).status).toBe(404);
    expect((await get('customer-invoices', outsider)).total).toBe(0);
    // Sales membaca untuk menjawab customer, tanpa bisa mengubah.
    expect((await i.detail(id, as.sela)).commands).toEqual([]);
    expect(
      (await http(outsider, 'post', `customer-invoices/${id}/cancel`, { version: 1, reason: 'x' }))
        .status,
    ).toBe(403);
  });

  it('surat jalan customer lain tidak bisa digabung', async () => {
    const [one, two] = [await i.delivered('10'), await i.delivered('10')];
    const customer = await f.insert('mdm.customer', {
      code: 'C2',
      name: 'Lain',
      payment_term_id: other.term,
    });
    await f.query(
      `update sales.sales_order set customer_id = $1
        where id = (select order_id from sales.delivery where id = $2)`,
      [customer, two],
    );
    expect(await code(i.body('DELIVERY', [one, two]))).toBe('SOURCES_MIXED');
  });

  it('dua faktur bersamaan hanya satu yang menagih surat jalannya', async () => {
    const one = await i.delivered('100');
    await f.query('begin');
    await f.query('select 1 from sales.delivery for update');
    const sent = [1, 2].map(() =>
      i.create(i.body('DELIVERY', [one])).then(({ status, body }) => body.code ?? status),
    );
    await sleep(700);
    await f.query('commit');
    expect((await Promise.all(sent)).sort()).toEqual([201, 'NOT_BILLABLE']);
    expect(await i.receivables()).toEqual([40000, 40000]);
  });

  it('nomor faktur pajaknya bisa menyusul, dan umur piutangnya terlihat', async () => {
    const id = await i.invoice('DELIVERY', [await i.delivered('100')]);
    await ok(
      http(users.fina, 'put', `customer-invoices/${id}`, {
        version: 1,
        taxInvoiceNo: '010.000-26.1',
        notes: null,
      }),
    );
    expect(await i.detail(id)).toMatchObject({ taxInvoiceNo: '010.000-26.1', version: 2 });
    expect((await get('customer-invoices?search=010.000', users.fina)).total).toBe(1);
    const { rows } = await get('reports/umur-piutang', users.fina);
    expect(rows).toHaveLength(1);
    expect(rows[0].slice(-2).map(Number)).toEqual([40000, 40000]);
  });
});
