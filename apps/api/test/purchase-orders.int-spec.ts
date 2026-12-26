import { describe, expect, it } from 'vitest';
import { purchasing } from './support/purchasing.ts';
import { stockFixture } from './support/stock-fixture.ts';

const f = stockFixture();
const p = purchasing(f);
const { http, item, users, other, dept } = f;
const { as, get, make, command, ok, requisition, orderBody, approveOrder, commitments } = p;

const line = (requisitionLineId: string, qty: string, unitPrice = '1000') => ({
  requisitionLineId,
  qty,
  unitPrice,
});
const save = async (id: string, body: object, user = as.proc) =>
  http(user, 'put', `purchase-orders/${id}`, {
    ...body,
    version: (await get(`purchase-orders/${id}`)).version,
  });
const post = async (body: object, user = as.proc) =>
  (await http(user, 'post', 'purchase-orders', body)).body.code;
const requisitionOf = (id: string) => get(`purchase-requisitions/${id}`);
const orderOf = (id: string) => get(`purchase-orders/${id}`);
const openLines = async (user = as.proc) => (await get('purchase-orders/open-lines', user)).items;

describe('Purchase Order', () => {
  it('commitment PR berpindah ke PO tanpa terhitung dua kali, dan kembali saat dibatalkan', async () => {
    const pr = await requisition([['TINTA', '10']]);
    expect(await commitments()).toEqual([10000, 0]);
    expect(await openLines()).toMatchObject([{ qtyOpen: '10', prNo: expect.any(String) }]);

    const first = await make('purchase-orders', orderBody([line(pr.line('TINTA'), '4', '900')]));
    expect(await commitments()).toEqual([6000, 3600]);
    expect(await openLines()).toMatchObject([{ qtyOpen: '6' }]);
    const second = await make('purchase-orders', orderBody([line(pr.line('TINTA'), '6')]));
    expect(await commitments()).toEqual([0, 9600]);
    expect(await requisitionOf(pr.id)).toMatchObject({
      status: 'ORDERED',
      lines: [{ qtyOrdered: '10' }],
    });
    expect(await openLines()).toEqual([]);

    await ok(command(`purchase-orders/${second}`, 'cancel', { reason: 'Vendor tutup' }));
    expect(await commitments()).toEqual([6000, 3600]);
    expect((await requisitionOf(pr.id)).status).toBe('APPROVED');
    expect((await orderOf(second)).commands).toEqual([]);

    // Sisa PR yang ditutup tidak terbuka lagi walau PO-nya dibatalkan.
    await ok(command(`purchase-requisitions/${pr.id}`, 'close'));
    expect(await commitments()).toEqual([0, 3600]);
    await ok(command(`purchase-orders/${first}`, 'cancel', { reason: 'Batal' }));
    expect((await requisitionOf(pr.id)).status).toBe('CLOSED');
    expect(await commitments()).toEqual([0, 0]);
  });

  it('disetujui Finance, dan juga Direktur bila lebih dari Rp50 juta', async () => {
    const pr = await requisition([
      ['TINTA', '1000'],
      ['OLI', '1000'],
    ]);
    const small = await make(
      'purchase-orders',
      orderBody([line(pr.line('TINTA'), '1000', '50000')]),
    );
    expect(await orderOf(small)).toMatchObject({
      poNo: expect.stringMatching(/^PO-PRT-\d{4}-0001$/),
      amount: '50000000',
      commands: ['update', 'submit', 'cancel'],
    });
    await approveOrder(small);
    expect(await orderOf(small)).toMatchObject({
      status: 'APPROVED',
      commands: ['amend', 'cancel'],
    });

    const big = await make('purchase-orders', orderBody([line(pr.line('OLI'), '1000', '50001')]));
    await approveOrder(big);
    expect((await orderOf(big)).status).toBe('SUBMITTED');
    expect((await command(`purchase-orders/${big}`, 'cancel', { reason: 'x' })).body.code).toBe(
      'WRONG_STATUS',
    );
    await ok(f.approve(big, as.dira));
    expect((await orderOf(big)).status).toBe('APPROVED');
  });

  it('qty tidak bisa melebihi sisa PR, juga saat dua PO dibuat bersamaan', async () => {
    const pr = await requisition([['TINTA', '10']]);
    const body = orderBody([line(pr.line('TINTA'), '3')]);
    expect(await post(orderBody([line(pr.line('TINTA'), '10.000001')]))).toBe('ORDER_EXCEEDS');
    const results = await Promise.all(
      Array.from({ length: 8 }, () => http(as.proc, 'post', 'purchase-orders', body)),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([
      201, 201, 201, 409, 409, 409, 409, 409,
    ]);
    expect(await commitments()).toEqual([1000, 9000]);
    const [id, ...others] = results.filter(({ status }) => status === 201).map((r) => r.body.id);
    for (const other of others) {
      await ok(command(`purchase-orders/${other}`, 'cancel', { reason: 'Ulang' }));
    }
    expect((await save(id, orderBody([line(pr.line('TINTA'), '10')]))).status).toBe(204);
    expect((await requisitionOf(pr.id)).status).toBe('ORDERED');
    expect((await save(id, orderBody([line(pr.line('TINTA'), '11')]))).body.code).toBe(
      'ORDER_EXCEEDS',
    );
    expect((await save(id, orderBody([line(pr.line('TINTA'), '3')]))).status).toBe(204);
    expect(await commitments()).toEqual([7000, 3000]);
  });

  it('PO yang disetujui hanya berubah lewat perubahan resmi dan approval ulang', async () => {
    const pr = await requisition([
      ['TINTA', '10'],
      ['OLI', '5'],
    ]);
    const id = await make('purchase-orders', orderBody([line(pr.line('TINTA'), '10')]));
    expect((await command(`purchase-orders/${id}`, 'amend', { reason: 'x' })).body.code).toBe(
      'WRONG_STATUS',
    );
    await approveOrder(id);
    const changed = orderBody([line(pr.line('OLI'), '5', '1200')]);
    expect((await save(id, changed)).body.code).toBe('WRONG_STATUS');

    await ok(command(`purchase-orders/${id}`, 'amend', { reason: 'Ganti barang' }));
    const vendor = await f.insert('mdm.vendor', {
      code: 'V2',
      name: 'Vendor dua',
      type: 'GOODS',
      payment_term_id: other.term,
    });
    expect((await save(id, { ...changed, vendorId: vendor })).body.code).toBe('VENDOR_FIXED');
    expect((await save(id, changed)).status).toBe(204);
    expect(await commitments()).toEqual([10000, 6000]);
    expect(await orderOf(id)).toMatchObject({
      status: 'DRAFT',
      revision: 1,
      amount: '6000',
      revisions: [
        { revision: 1, reason: 'Ganti barang', lines: [{ qty: '10', unitPrice: '1000' }] },
      ],
    });
    await approveOrder(id);
    expect((await orderOf(id)).status).toBe('APPROVED');
  });

  it('PO dari PR yang sudah ditutup boleh dikurangi tetapi tidak ditambah', async () => {
    const pr = await requisition([['TINTA', '10']]);
    const id = await make('purchase-orders', orderBody([line(pr.line('TINTA'), '4')]));
    await ok(command(`purchase-requisitions/${pr.id}`, 'close'));
    const change = async (qty: string) =>
      (await save(id, orderBody([line(pr.line('TINTA'), qty)]))).body.code;
    expect(await change('5')).toBe('REQUISITION_NOT_OPEN');
    expect(await change('3')).toBeUndefined();
    expect(await commitments()).toEqual([0, 3000]);
    expect(await post(orderBody([line(pr.line('TINTA'), '1')]))).toBe('REQUISITION_NOT_OPEN');
  });

  it('menolak PR yang belum disetujui, baris ganda, dan data yang tidak lengkap', async () => {
    const pr = await requisition([['TINTA', '10']]);
    const tinta = pr.line('TINTA');
    expect(await post(orderBody([line(tinta, '1')], { vendorReason: ' ' }))).toBe(
      'VENDOR_REASON_REQUIRED',
    );
    expect(await post(orderBody([line(tinta, '1'), line(tinta, '1')]))).toBe('LINE_DUPLICATE');
    expect(await post(orderBody([line(other.vendor!, '1')]))).toBe('LINE_UNKNOWN');
    expect(await post(orderBody([line(tinta, '1')], { vendorId: other.customer }))).toBe(
      'VENDOR_UNKNOWN',
    );
    expect(await post(orderBody([line(tinta, '1')], { paymentTermId: other.vendor }))).toBe(
      'PAYMENT_TERM_UNKNOWN',
    );
    const id = await make('purchase-orders', orderBody([line(tinta, '1')]));
    const twice = orderBody([line(tinta, '1'), line(tinta, '2')]);
    expect((await save(id, twice)).body.code).toBe('LINE_DUPLICATE');
    const silent = orderBody([line(tinta, '1')], { vendorReason: null });
    expect((await save(id, silent)).body.code).toBe('VENDOR_REASON_REQUIRED');

    const draft = await make(
      'purchase-requisitions',
      {
        departmentId: dept.PRT,
        warehouseId: other['WH-PRT'],
        needDate: '2027-01-15',
        purpose: 'Draft',
        lines: [{ itemId: item.OLI, qty: '1', estPrice: '1', notes: null }],
      },
      as.dewi,
    );
    const { lines } = await get(`purchase-requisitions/${draft}`, as.dewi);
    expect(await post(orderBody([line(lines[0].id, '1')]))).toBe('REQUISITION_NOT_OPEN');
    expect(await openLines()).toMatchObject([{ qtyOpen: '9' }]);
  });

  it('satu PO hanya untuk satu gudang, di BU yang ditugaskan', async () => {
    const both = await f.user('lintas', ['DEPT_USER'], ['LEM']);
    await f.join(both, 'LEM');
    const spvLem = await f.user('spv-lem', ['DEPT_SUPERVISOR'], ['LEM']);
    await f.join(spvLem, 'LEM');
    const lem = await make(
      'purchase-requisitions',
      {
        departmentId: dept.LEM,
        warehouseId: other['WH-LEM'],
        needDate: '2027-01-15',
        purpose: 'Lem',
        lines: [{ itemId: item.TINTA, qty: '1', estPrice: '1', notes: null }],
      },
      both,
    );
    await http(both, 'post', `purchase-requisitions/${lem}/submit`, { version: 1 }).expect(204);
    await ok(f.approve(lem, spvLem));
    const lemLine = (await requisitionOf(lem)).lines[0].id;
    const pr = await requisition([['TINTA', '10']]);
    expect(await post(orderBody([line(pr.line('TINTA'), '1'), line(lemLine, '1')]))).toBe(
      'MIXED_WAREHOUSES',
    );
    const id = await make('purchase-orders', orderBody([line(pr.line('TINTA'), '1')]));
    expect((await save(id, orderBody([line(lemLine, '1')]))).body.code).toBe('MIXED_WAREHOUSES');

    const eng = await f.user('proc-eng', ['PROCUREMENT'], ['ENG']);
    expect(await post(orderBody([line(pr.line('TINTA'), '1')]), eng)).toBe('BU_FORBIDDEN');
    expect(await openLines(eng)).toEqual([]);
    expect((await get('purchase-orders', eng)).total).toBe(0);
    await http(eng, 'get', `purchase-orders/${id}`).expect(404);
    await http(eng, 'post', `purchase-orders/${id}/submit`, { version: 1 }).expect(403);
    expect((await get(`purchase-orders/${id}`, users.fina)).commands).toEqual([]);
  });
});

describe('RFQ', () => {
  const vendors: string[] = [];
  const setup = async () => {
    vendors.length = 0;
    for (const code of ['VA', 'VB']) {
      vendors.push(
        await f.insert('mdm.vendor', {
          code,
          name: `Vendor ${code}`,
          type: 'GOODS',
          payment_term_id: other.term,
        }),
      );
    }
    const pr = await requisition([
      ['TINTA', '10'],
      ['OLI', '2'],
    ]);
    const id = await make('rfqs', {
      dueDate: '2027-01-05',
      notes: null,
      lines: [
        { requisitionLineId: pr.line('TINTA'), qty: '10' },
        { requisitionLineId: pr.line('OLI'), qty: '2' },
      ],
    });
    return { pr, id };
  };
  const quote = async (id: string, vendorId: string, prices: string[], more: object = {}) => {
    const { version, lines } = await get(`rfqs/${id}`);
    return http(as.proc, 'put', `rfqs/${id}/quotations`, {
      version,
      vendorId,
      quoteNo: null,
      validUntil: null,
      notes: null,
      prices: prices.map((unitPrice, index) => ({ rfqLineId: lines[index]?.id, unitPrice })),
      ...more,
    });
  };
  const award = async (id: string, vendorId: string, reason: string | null = null) => {
    const { quotations } = await get(`rfqs/${id}`);
    const quotation = quotations.find(
      (row: { vendor: { id: string } }) => row.vendor.id === vendorId,
    );
    return command(`rfqs/${id}`, 'award', { quotationId: quotation?.id ?? other.vendor, reason });
  };

  it('vendor yang bukan termurah butuh alasan, dan pemenangnya langsung menjadi draft PO', async () => {
    const { pr, id } = await setup();
    expect((await get(`rfqs/${id}`)).commands).toEqual(['quote', 'cancel']);
    // Total A 1.100, total B 1.200 walau harga satuan tintanya lebih murah.
    await ok(quote(id, vendors[0]!, ['100', '50']));
    await ok(quote(id, vendors[1]!, ['90', '150']));
    expect((await get(`rfqs/${id}`)).quotations).toMatchObject([
      { vendor: { code: 'VA' }, amount: '1100', lowest: true },
      { vendor: { code: 'VB' }, amount: '1200', lowest: false },
    ]);
    expect((await award(id, vendors[1]!)).body.code).toBe('VENDOR_REASON_REQUIRED');
    expect((await award(id, other.vendor!)).body.code).toBe('QUOTATION_UNKNOWN');
    await ok(award(id, vendors[1]!, 'Lebih cepat kirim'));

    const { status, order, commands } = await get(`rfqs/${id}`);
    expect({ status, commands }).toEqual({ status: 'AWARDED', commands: [] });
    expect(await orderOf(order.id)).toMatchObject({
      status: 'DRAFT',
      vendor: { code: 'VB' },
      vendorReason: 'Lebih cepat kirim',
      expectedDate: '2027-01-15',
      amount: '1200',
      lines: [{ unitPrice: '90' }, { unitPrice: '150' }],
    });
    expect(await commitments()).toEqual([0, 1200]);

    const change = async (price: string, more: object = {}) =>
      (
        await save(
          order.id,
          orderBody([line(pr.line('TINTA'), '10', price)], { vendorId: vendors[1], ...more }),
        )
      ).body.code;
    expect(await change('90.01')).toBe('PRICE_ABOVE_QUOTE');
    expect(await change('80', { vendorId: vendors[0] })).toBe('VENDOR_FIXED');
    expect(await change('80', { vendorReason: null })).toBeUndefined();
    expect((await orderOf(order.id)).vendorReason).toBe('Lebih cepat kirim');
  });

  it('penawaran bisa diganti, harus lengkap, dan masih berlaku saat dipilih', async () => {
    const { id } = await setup();
    expect((await quote(id, vendors[0]!, ['100'])).body.code).toBe('PRICES_INCOMPLETE');
    expect((await quote(id, other.customer!, ['1', '1'])).body.code).toBe('VENDOR_UNKNOWN');
    await ok(quote(id, vendors[0]!, ['100', '50'], { validUntil: '2020-01-01' }));
    expect((await award(id, vendors[0]!)).body.code).toBe('QUOTATION_EXPIRED');
    await ok(quote(id, vendors[0]!, ['95', '50'], { validUntil: '2099-01-01' }));
    expect((await get(`rfqs/${id}`)).quotations).toMatchObject([{ amount: '1050' }]);
    await ok(award(id, vendors[0]!));
    expect((await quote(id, vendors[1]!, ['1', '1'])).body.code).toBe('WRONG_STATUS');
  });

  it('dua pemilihan bersamaan hanya membuat satu PO', async () => {
    const { id } = await setup();
    await ok(quote(id, vendors[0]!, ['100', '50']));
    const { version, quotations } = await get(`rfqs/${id}`);
    const results = await Promise.all(
      [1, 2].map(() =>
        http(as.proc, 'post', `rfqs/${id}/award`, {
          version,
          quotationId: quotations[0].id,
          reason: null,
        }),
      ),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([204, 409]);
    expect((await get('purchase-orders')).total).toBe(1);
  });

  it('tidak bisa memilih bila barangnya sudah dipesan lewat PO lain, dan bisa dibatalkan', async () => {
    const { pr, id } = await setup();
    await ok(quote(id, vendors[0]!, ['100', '50']));
    await make('purchase-orders', orderBody([line(pr.line('TINTA'), '1')]));
    expect((await award(id, vendors[0]!)).body.code).toBe('ORDER_EXCEEDS');
    expect((await get(`rfqs/${id}`)).status).toBe('OPEN');
    const eng = await f.user('proc-eng', ['PROCUREMENT'], ['ENG']);
    await http(eng, 'get', `rfqs/${id}`).expect(404);
    expect((await get('rfqs', eng)).total).toBe(0);
    await http(eng, 'post', `rfqs/${id}/cancel`, { version: 2 }).expect(403);
    await ok(command(`rfqs/${id}`, 'cancel'));
    expect(await get(`rfqs/${id}`)).toMatchObject({ status: 'CANCELLED', commands: [] });
  });
});
