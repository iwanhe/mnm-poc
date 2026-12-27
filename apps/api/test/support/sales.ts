import { beforeEach, expect } from 'vitest';
import type { stockFixture } from './stock-fixture.ts';
import type { SignedInUser } from './test-users.ts';

type People = Record<'sela' | 'ppic' | 'mgr' | 'dira', SignedInUser>;

/**
 * Sales dan Produksi di atas `stockFixture`: dua mesin dengan tarif, dan produk BOX yang dibuat
 * dari LEMBAR, yang dibuat dari KERTAS.
 */
export function selling(f: ReturnType<typeof stockFixture>) {
  const { http, item, users, bu, other } = f;
  const as = {} as People;
  const center: Record<string, string> = {};

  beforeEach(async () => {
    as.sela = await f.user('sela', ['SALES'], ['PRT', 'LEM', 'ENG']);
    as.ppic = await f.user('ppic', ['PPIC'], ['PRT', 'LEM']);
    as.mgr = await f.user('mgr', ['PRODUCTION_MANAGER'], ['PRT', 'LEM']);
    as.dira = await f.user('dira', ['DIRECTOR'], ['PRT', 'LEM', 'ENG']);
    await f.query(`update mdm.item_category set material_group = 'PAPER' where code = 'HVS'`);
    await f.query(`update mdm.location set io_code = '331' where code = 'PRT-WIP_STAGING'`);
    for (const [name, code] of [
      ['BOX', 'RM.BHN.0000000101'],
      ['LEMBAR', 'RM.BHN.0000000102'],
    ] as const) {
      item[name] = await f.insert('mdm.item', {
        code,
        name: `Item ${name}`,
        item_category_id: other.plain,
        uom_id: other.kg,
        stockable: true,
        lot_control: false,
        cost_class: 'UNM',
      });
    }
    for (const [code, machine, labour, overhead] of [
      ['CETAK', '400000', '25000', '50000'],
      ['POTONG', '100000', '20000', '30000'],
    ] as const) {
      center[code] = await f.insert('production.work_center', {
        code,
        name: code,
        business_unit_id: bu.PRT,
      });
      await f.insert('production.work_rate', {
        work_center_id: center[code],
        valid_from: '2020-01-01',
        machine_rate: machine,
        labour_rate: labour,
        overhead_rate: overhead,
        created_by: users.fina.userId,
      });
    }
  });

  const get = async (path: string, user = as.sela) =>
    (await http(user, 'get', path).expect(200)).body;
  const make = async (path: string, body: object, user = as.sela): Promise<string> => {
    const response = await http(user, 'post', path, body);
    expect(response.body).toMatchObject({ id: expect.any(String) });
    return response.body.id;
  };
  const command = async (path: string, name: string, body: object = {}, user = as.sela) =>
    http(user, 'post', `${path}/${name}`, { version: (await get(path, user)).version, ...body });
  const ok = async (sending: Promise<{ status: number; body: unknown }>) => {
    const { status, body } = await sending;
    expect({ status, body }).toEqual({ status: 204, body: {} });
  };

  const material = (code: string, qty: string, scrapPct = '0', setupQty = '0') => ({
    itemId: item[code],
    qty,
    scrapPct,
    setupQty,
  });
  const operation = (code: string, setupHours: string, outputPerHour: string, workers: number) => ({
    name: code,
    workCenterId: center[code],
    setupHours,
    outputPerHour,
    workers,
    subconPrice: null,
  });

  /** Recipe yang langsung disetujui; hasilnya id versinya. */
  const recipe = async (
    code: string,
    outputQty: string,
    materials: object[],
    operations: object[],
  ) => {
    const id = await make(
      'recipes',
      {
        itemId: item[code],
        businessUnitId: bu.PRT,
        outputQty,
        notes: null,
        materials,
        byProducts: [],
        operations,
      },
      as.ppic,
    );
    await ok(command(`recipe-versions/${id}`, 'submit', {}, as.ppic));
    await ok(f.approve(id, as.mgr));
    return id;
  };

  /** Recipe dua tingkat: 10.000 BOX butuh 2.570 LEMBAR, lalu 5,64 KERTAS. */
  const boxRecipes = async () => ({
    LEMBAR: await recipe(
      'LEMBAR',
      '500',
      [material('KERTAS', '1', '0', '0.5')],
      [operation('CETAK', '0.5', '4000', 3)],
    ),
    BOX: await recipe(
      'BOX',
      '1000',
      [material('LEMBAR', '250', '2', '20'), material('TINTA', '1')],
      [
        operation('POTONG', '1', '5000', 2),
        {
          name: 'Laminasi',
          workCenterId: null,
          setupHours: '0',
          outputPerHour: null,
          workers: 0,
          subconPrice: '25',
        },
      ],
    ),
  });

  /** Satu baris BOX 10.000, kecuali diganti. */
  const inquiryBody = (more: object = {}) => ({
    salesType: '101',
    customerId: other.customer,
    needDate: '2027-02-01',
    notes: null,
    lines: [{ itemId: item.BOX, description: 'Kemasan', qty: '10000', uomId: null }],
    ...more,
  });
  const inquiry = async (more: object = {}) => {
    const id = await make('inquiries', inquiryBody(more));
    const { lines } = await get(`inquiries/${id}`);
    return { id, line: lines[0].id as string };
  };
  const estimate = (inquiryLineId: string, more: object = {}, user = as.sela) =>
    http(user, 'post', 'estimates', { inquiryLineId, notes: null, prices: [], ...more });

  const quotationBody = (inquiryLineId: string, line: object = {}, more: object = {}) => ({
    paymentTermId: other.term,
    validUntil: '2099-01-01',
    notes: null,
    lines: [
      {
        inquiryLineId,
        unitPrice: '400',
        estimateId: null,
        manualCost: null,
        costNote: null,
        ...line,
      },
    ],
    ...more,
  });

  /** Quotation dengan satu baris yang sudah diterima customer; hasilnya id dan id barisnya. */
  const accepted = async (
    line: object = { manualCost: '300', costNote: 'Taksiran' },
    more = {},
  ) => {
    const source = await inquiry({
      lines: [{ itemId: null, description: 'Jasa desain', qty: '10', uomId: other.kg }],
      ...more,
    });
    return acceptQuotation(source, line);
  };
  const acceptQuotation = async (source: { id: string; line: string }, line: object) => {
    const id = await make('quotations', {
      inquiryId: source.id,
      ...quotationBody(source.line, line),
    });
    await ok(command(`quotations/${id}`, 'submit'));
    await ok(f.approve(id, as.dira));
    await ok(command(`quotations/${id}`, 'accept', { response: 'Email' }));
    return { id, line: (await get(`quotations/${id}`)).lines[0].id as string };
  };

  const priceBody = (kind: 'PRICE_LIST' | 'AGREEMENT', lines: object[], more: object = {}) => ({
    kind,
    salesType: '101',
    customerId: kind === 'AGREEMENT' ? other.customer : null,
    validFrom: '2020-01-01',
    validUntil: kind === 'AGREEMENT' ? '2099-12-31' : null,
    customerPo: kind === 'AGREEMENT' ? 'KONTRAK-1' : null,
    paymentTermId: kind === 'AGREEMENT' ? other.term : null,
    notes: null,
    lines,
    ...more,
  });
  const priceLine = (code: string, unitPrice: string, maxQty: string | null = null) => ({
    itemId: item[code],
    unitPrice,
    maxQty,
  });
  /** Harga yang sudah disetujui Direktur; hasilnya id dan id baris pertamanya. */
  const approvedPrice = async (kind: 'PRICE_LIST' | 'AGREEMENT', lines: object[], more = {}) => {
    const id = await make('price-agreements', priceBody(kind, lines, more));
    await ok(command(`price-agreements/${id}`, 'submit'));
    await ok(f.approve(id, as.dira));
    return { id, line: (await get(`price-agreements/${id}`)).lines[0].id as string };
  };

  const orderLine = (priceLineId: string, qty: string, more: object = {}) => ({
    priceLineId,
    qty,
    dueDate: '2027-02-01',
    overPct: '0',
    underPct: '0',
    ...more,
  });
  const orderBody = (
    source: 'QUOTATION' | 'AGREEMENT' | 'PRICE_LIST',
    sourceId: string | null,
    lines: object[],
    more: object = {},
  ) => ({
    source,
    sourceId,
    salesType: source === 'PRICE_LIST' ? '101' : null,
    customerId: source === 'PRICE_LIST' ? other.customer : null,
    paymentTermId: source === 'PRICE_LIST' ? other.term : null,
    customerPo: 'PO-1',
    notes: null,
    lines,
    ...more,
  });

  /** SO BOX yang sudah dikonfirmasi, dari price list. */
  const confirmedOrder = async (qty = '10000', line: object = {}, more: object = {}) => {
    const price = await approvedPrice('PRICE_LIST', [priceLine('BOX', '400')], more);
    const id = await make(
      'sales-orders',
      orderBody('PRICE_LIST', null, [orderLine(price.line, qty, line)], more),
    );
    await ok(command(`sales-orders/${id}`, 'confirm'));
    return { id, line: (await get(`sales-orders/${id}`)).lines[0].id as string };
  };

  const jobBody = (more: object = {}) => ({
    source: 'INTERNAL',
    sourceLineId: null,
    itemId: null,
    qty: '10000',
    dueDate: '2027-02-01',
    locationId: f.loc['PRT-WIP_STAGING'],
    notes: null,
    ...more,
  });
  const approveJob = async (id: string) => {
    await ok(command(`jobs/${id}`, 'submit', {}, as.ppic));
    await ok(f.approve(id, as.mgr));
  };

  return {
    confirmedOrder,
    jobBody,
    approveJob,
    accepted,
    acceptQuotation,
    priceBody,
    priceLine,
    approvedPrice,
    orderLine,
    orderBody,
    as,
    center,
    get,
    make,
    command,
    ok,
    material,
    operation,
    recipe,
    boxRecipes,
    inquiryBody,
    inquiry,
    estimate,
    quotationBody,
  };
}
