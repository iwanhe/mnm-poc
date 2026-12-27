import { describe, expect, it } from 'vitest';
import { selling } from './support/sales.ts';
import { stockFixture } from './support/stock-fixture.ts';

const f = stockFixture();
const s = selling(f);
const { http, item, other, bu } = f;
const { as, get, make, command, ok, approvedPrice, priceBody, priceLine, orderBody, orderLine } = s;

const post = async (path: string, body: object, user = as.sela) =>
  (await http(user, 'post', path, body)).body;
const currentPrice = async (code: string, customerId = other.customer) =>
  (await get(`price-agreements/current?salesType=101&customerId=${customerId}`)).find(
    (row: { item: { id: string } }) => row.item.id === item[code],
  );
const save = async (id: string, body: object, user = as.sela) => {
  const { version } = await get(`sales-orders/${id}`);
  const {
    source: _a,
    sourceId: _b,
    salesType: _c,
    customerId: _d,
    ...rest
  } = body as Record<string, unknown>;
  return http(user, 'put', `sales-orders/${id}`, { ...rest, version });
};

describe('price list', () => {
  it('berlaku setelah disetujui Direktur, dan harga customer mengalahkan yang umum', async () => {
    const draft = await make(
      'price-agreements',
      priceBody('PRICE_LIST', [priceLine('BOX', '400')]),
    );
    expect(await get(`price-agreements/${draft}`)).toMatchObject({
      docNo: expect.stringMatching(/^PL-PRT-\d{4}-0001$/),
      status: 'DRAFT',
      commands: ['update', 'submit'],
    });
    expect(await currentPrice('BOX')).toBeUndefined();
    await ok(command(`price-agreements/${draft}`, 'submit'));
    expect(await currentPrice('BOX')).toBeUndefined();
    await expect(f.query('update sales.price_agreement_line set unit_price = 1')).rejects.toThrow(
      'sudah diajukan',
    );
    await ok(f.approve(draft, as.dira));
    expect(await currentPrice('BOX')).toMatchObject({ unitPrice: '400' });
    expect((await get(`price-agreements/${draft}`)).commands).toEqual(['close']);

    await approvedPrice('PRICE_LIST', [priceLine('BOX', '350')], { customerId: other.customer });
    await approvedPrice('PRICE_LIST', [priceLine('BOX', '500')], { validFrom: '2021-01-01' });
    expect((await currentPrice('BOX')).unitPrice).toBe('350');
    const second = await f.insert('mdm.customer', {
      code: 'C2',
      name: 'Lain',
      payment_term_id: other.term,
    });
    expect((await currentPrice('BOX', second)).unitPrice).toBe('500');
  });

  it('tidak berlaku di luar tanggalnya, setelah ditutup, atau untuk tipe lain', async () => {
    await approvedPrice('PRICE_LIST', [priceLine('BOX', '1')], { validFrom: '2099-01-01' });
    await approvedPrice('PRICE_LIST', [priceLine('BOX', '2')], { validUntil: '2020-02-01' });
    await approvedPrice('PRICE_LIST', [priceLine('BOX', '3')], { salesType: '201' });
    expect(await currentPrice('BOX')).toBeUndefined();
    const { id } = await approvedPrice('PRICE_LIST', [priceLine('BOX', '4')]);
    expect((await currentPrice('BOX')).unitPrice).toBe('4');
    await ok(command(`price-agreements/${id}`, 'close'));
    expect(await currentPrice('BOX')).toBeUndefined();
    expect((await command(`price-agreements/${id}`, 'close')).body.code).toBe('WRONG_STATUS');
  });

  it.each<[string, () => object, string]>([
    [
      'item ganda',
      () => ({ lines: [priceLine('BOX', '1'), priceLine('BOX', '2')] }),
      'ITEM_DUPLICATE',
    ],
    ['tanggal terbalik', () => ({ validUntil: '2019-01-01' }), 'DATES_REVERSED'],
    [
      'qty di price list',
      () => ({ lines: [priceLine('BOX', '1', '5')] }),
      'PRICE_LIST_ONLY_PRICES',
    ],
    ['PO di price list', () => ({ customerPo: 'X' }), 'PRICE_LIST_ONLY_PRICES'],
    [
      'item asing',
      () => ({ lines: [{ ...priceLine('BOX', '1'), itemId: other.term }] }),
      'ITEM_UNKNOWN',
    ],
  ])('menolak %s', async (_, more, code) => {
    const body = { ...priceBody('PRICE_LIST', [priceLine('BOX', '1')]), ...more() };
    expect((await post('price-agreements', body)).code).toBe(code);
  });

  it('hanya untuk BU user', async () => {
    const lem = await f.user('sales-lem', ['SALES'], ['LEM']);
    const body = priceBody('PRICE_LIST', [priceLine('BOX', '1')]);
    expect((await post('price-agreements', body, lem)).code).toBe('BU_FORBIDDEN');
    const id = await make('price-agreements', body);
    await http(lem, 'get', `price-agreements/${id}`).expect(404);
    expect((await get('price-agreements', lem)).total).toBe(0);
    expect((await get('price-agreements?kind=AGREEMENT')).total).toBe(0);
    expect(
      (await http(lem, 'post', `price-agreements/${id}/submit`, { version: 1 })).body.code,
    ).toBe('BU_FORBIDDEN');
    const path = `price-agreements/current?salesType=101&customerId=${other.customer}`;
    expect((await http(lem, 'get', path)).body.code).toBe('BU_FORBIDDEN');
  });
});

describe('agreement', () => {
  it('dirilis bertahap menjadi Sales Order sampai batas qty-nya', async () => {
    const { id, line } = await approvedPrice('AGREEMENT', [priceLine('BOX', '300', '100')]);
    const agreement = await get(`price-agreements/${id}`);
    expect(agreement).toMatchObject({
      docNo: expect.stringMatching(/^\d{2}3400000001$/),
      kind: 'AGREEMENT',
      lines: [{ maxQty: '100', orderedQty: '0' }],
      commands: ['close', 'order'],
    });
    const first = await make('sales-orders', orderBody('AGREEMENT', id, [orderLine(line, '60')]));
    expect(await get(`sales-orders/${first}`)).toMatchObject({
      orderNo: expect.stringMatching(/^\d{2}3110100001$/),
      source: 'AGREEMENT',
      sourceDocument: { id },
      customer: { id: other.customer },
      paymentTerm: { id: other.term },
      amount: '18000',
      lines: [{ item: { id: item.BOX }, unitPrice: '300', qty: '60' }],
    });
    const over = orderBody('AGREEMENT', id, [orderLine(line, '40.000001')]);
    expect((await post('sales-orders', over)).code).toBe('ORDER_EXCEEDS');
    const twice = orderBody('AGREEMENT', id, [orderLine(line, '30'), orderLine(line, '30')]);
    expect((await post('sales-orders', twice)).code).toBe('ORDER_EXCEEDS');
    // Sisa milik SO ini sendiri tetap boleh dipakai saat mengubahnya.
    await ok(save(first, orderBody('AGREEMENT', id, [orderLine(line, '100')])));
    expect((await get(`price-agreements/${id}`)).lines[0].orderedQty).toBe('100');
    await ok(command(`sales-orders/${first}`, 'cancel', { reason: 'Batal' }));
    expect((await get(`price-agreements/${id}`)).lines[0].orderedQty).toBe('0');
  });

  it('dua rilis bersamaan tidak melebihi batas', async () => {
    const { id, line } = await approvedPrice('AGREEMENT', [priceLine('BOX', '300', '10')]);
    const body = orderBody('AGREEMENT', id, [orderLine(line, '3')]);
    const results = await Promise.all(
      Array.from({ length: 8 }, () => http(as.sela, 'post', 'sales-orders', body)),
    );
    expect(results.filter(({ status }) => status === 201)).toHaveLength(3);
  });

  it('tidak bisa dipesan sebelum disetujui, setelah ditutup, atau di luar tanggalnya', async () => {
    const body = priceBody('AGREEMENT', [priceLine('BOX', '1')]);
    for (const missing of ['customerId', 'customerPo', 'paymentTermId', 'validUntil']) {
      expect((await post('price-agreements', { ...body, [missing]: null })).code).toBe(
        'AGREEMENT_INCOMPLETE',
      );
    }
    const draft = await make('price-agreements', body);
    const draftLine = (await get(`price-agreements/${draft}`)).lines[0].id;
    const order = async (id: string, line: string) =>
      (await post('sales-orders', orderBody('AGREEMENT', id, [orderLine(line, '1')]))).code;
    expect(await order(draft, draftLine)).toBe('AGREEMENT_INACTIVE');
    const later = await approvedPrice('AGREEMENT', [priceLine('BOX', '1')], {
      validFrom: '2099-01-01',
    });
    expect(await order(later.id, later.line)).toBe('AGREEMENT_INACTIVE');
    expect((await get(`price-agreements/${later.id}`)).commands).toEqual(['close']);
    const list = await approvedPrice('PRICE_LIST', [priceLine('BOX', '1')]);
    expect(await order(list.id, list.line)).toBe('AGREEMENT_INACTIVE');
    const closed = await approvedPrice('AGREEMENT', [priceLine('BOX', '1')]);
    const waiting = await make(
      'sales-orders',
      orderBody('AGREEMENT', closed.id, [orderLine(closed.line, '1')]),
    );
    await ok(command(`price-agreements/${closed.id}`, 'close'));
    expect(await order(closed.id, closed.line)).toBe('AGREEMENT_INACTIVE');
    expect((await command(`sales-orders/${waiting}`, 'confirm')).body.code).toBe(
      'AGREEMENT_INACTIVE',
    );
  });
});

describe('Sales Order', () => {
  it('dibuat dari quotation yang diterima, tidak melebihi qty-nya', async () => {
    const quotation = await s.accepted();
    const id = await make(
      'sales-orders',
      orderBody('QUOTATION', quotation.id, [
        orderLine(quotation.line, '6', { dueDate: '2027-03-01', overPct: '5', underPct: '2.5' }),
        orderLine(quotation.line, '4'),
      ]),
    );
    expect(await get(`sales-orders/${id}`)).toMatchObject({
      status: 'DRAFT',
      salesType: '101',
      source: 'QUOTATION',
      customerPo: 'PO-1',
      dueDate: '2027-02-01',
      amount: '4000',
      lines: [
        { description: 'Jasa desain', item: null, uom: 'KG', overPct: '5', underPct: '2.5' },
        { dueDate: '2027-02-01', unitPrice: '400', amount: '1600' },
      ],
      commands: ['update', 'confirm', 'cancel'],
    });
    expect(await get(`quotations/${quotation.id}`)).toMatchObject({
      lines: [{ orderedQty: '10' }],
      commands: [],
    });
    const more = orderBody('QUOTATION', quotation.id, [orderLine(quotation.line, '1')]);
    expect((await post('sales-orders', more)).code).toBe('ORDER_EXCEEDS');

    await ok(command(`sales-orders/${id}`, 'confirm'));
    expect(await get(`sales-orders/${id}`)).toMatchObject({
      status: 'CONFIRMED',
      commands: ['cancel', 'job'],
    });
    expect((await save(id, more)).body.code).toBe('WRONG_STATUS');
    expect((await command(`sales-orders/${id}`, 'confirm')).body.code).toBe('WRONG_STATUS');
    await expect(f.query('update sales.sales_order_line set qty = 1')).rejects.toThrow(
      'sudah dikonfirmasi',
    );
    await ok(command(`sales-orders/${id}`, 'cancel', { reason: 'Customer batal' }));
    expect((await command(`sales-orders/${id}`, 'cancel', { reason: 'x' })).body.code).toBe(
      'WRONG_STATUS',
    );
    expect((await get(`quotations/${quotation.id}`)).commands).toEqual(['order']);
  });

  it('quotation yang belum diterima tidak bisa menjadi Sales Order', async () => {
    const { id: inquiryId, line } = await s.inquiry({
      lines: [{ itemId: null, description: 'Jasa', qty: '1', uomId: other.kg }],
    });
    const id = await make('quotations', {
      inquiryId,
      ...s.quotationBody(line, { manualCost: '1', costNote: 'x' }),
    });
    const quoted = (await get(`quotations/${id}`)).lines[0].id;
    const body = orderBody('QUOTATION', id, [orderLine(quoted, '1')]);
    expect((await post('sales-orders', body)).code).toBe('QUOTATION_NOT_ACCEPTED');
  });

  it('dari price list memakai harga hari ini, dan ditolak bila harganya sudah berubah', async () => {
    const old = await approvedPrice('PRICE_LIST', [priceLine('BOX', '400')]);
    const body = orderBody('PRICE_LIST', null, [orderLine(old.line, '10')]);
    const id = await make('sales-orders', body);
    expect(await get(`sales-orders/${id}`)).toMatchObject({
      source: 'PRICE_LIST',
      sourceDocument: null,
      amount: '4000',
    });
    const fresh = await approvedPrice('PRICE_LIST', [priceLine('BOX', '450')]);
    expect((await command(`sales-orders/${id}`, 'confirm')).body.code).toBe('PRICE_CHANGED');
    expect((await post('sales-orders', body)).code).toBe('PRICE_CHANGED');
    await ok(save(id, orderBody('PRICE_LIST', null, [orderLine(fresh.line, '10')])));
    await ok(command(`sales-orders/${id}`, 'confirm'));
    expect((await get(`sales-orders/${id}`)).amount).toBe('4500');
  });

  it('butuh sumber harga, termin, customer aktif, dan nomor PO', async () => {
    const { line } = await approvedPrice('PRICE_LIST', [priceLine('BOX', '400')]);
    const body = orderBody('PRICE_LIST', null, [orderLine(line, '1')]);
    const code = async (more: object) => (await post('sales-orders', { ...body, ...more })).code;
    expect(await code({ customerId: null })).toBe('CUSTOMER_REQUIRED');
    expect(await code({ paymentTermId: null })).toBe('PAYMENT_TERM_REQUIRED');
    expect(await code({ customerPo: ' ' })).toBe('VALIDATION_FAILED');
    expect(await code({ source: 'QUOTATION' })).toBe('SOURCE_REQUIRED');
    const quotation = await s.accepted();
    const wrong = orderBody('QUOTATION', quotation.id, [orderLine(line, '1')]);
    expect((await post('sales-orders', wrong)).code).toBe('PRICE_UNKNOWN');
    await f.query('update mdm.customer set active = false');
    expect(await code({})).toBe('PARENT_INACTIVE');
  });

  it('gudang dan PPIC membacanya tanpa harga, dan BU lain tidak membacanya', async () => {
    const { id: agreementId, line } = await approvedPrice('AGREEMENT', [priceLine('BOX', '300')]);
    const body = orderBody('AGREEMENT', agreementId, [orderLine(line, '5')]);
    const id = await make('sales-orders', body);
    for (const user of [as.ppic, f.users.gudang]) {
      const detail = await get(`sales-orders/${id}`, user);
      expect(detail).toMatchObject({ amount: null, lines: [{ unitPrice: null, amount: null }] });
      expect(detail.commands).toEqual([]);
      expect((await get('sales-orders', user)).items).toMatchObject([{ amount: null }]);
    }
    const lem = await f.user('sales-lem', ['SALES'], ['LEM']);
    await http(lem, 'get', `sales-orders/${id}`).expect(404);
    expect((await get('sales-orders', lem)).total).toBe(0);
    expect((await post('sales-orders', body, lem)).code).toBe('BU_FORBIDDEN');
    const quotation = await s.accepted();
    const quoted = orderBody('QUOTATION', quotation.id, [orderLine(quotation.line, '1')]);
    expect((await post('sales-orders', quoted, lem)).code).toBe('BU_FORBIDDEN');
    expect((await http(lem, 'post', `sales-orders/${id}/confirm`, { version: 1 })).body.code).toBe(
      'BU_FORBIDDEN',
    );
    const cancel = { version: 1, reason: 'x' };
    expect((await http(lem, 'post', `sales-orders/${id}/cancel`, cancel)).body.code).toBe(
      'BU_FORBIDDEN',
    );
    expect((await get(`sales-orders/${id}`)).businessUnit.id).toBe(bu.PRT);
  });
});
