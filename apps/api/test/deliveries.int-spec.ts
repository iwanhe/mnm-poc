import { beforeEach, describe, expect, it } from 'vitest';
import { selling } from './support/sales.ts';
import { DAY, stockFixture, YEAR } from './support/stock-fixture.ts';

const f = stockFixture();
const s = selling(f);
const { http, item, loc, other, users } = f;
const { as, get, make, command, ok, confirmedOrder, accepted } = s;

const DAY_AFTER = `${YEAR}-03-12`;
let lot: string;
let stock: string;

const balanceOf = (location: string, lotNo?: string) =>
  f.number(
    `select b.id::text as n from inventory.stock_balance b
       left join inventory.item_lot t on t.id = b.lot_id
      where b.item_id = $1 and b.location_id = $2 and b.qty_on_hand > 0
        and ($3::text is null or t.lot_no = $3)`,
    [item.BOX, loc[location], lotNo ?? null],
  );
const deliver = (orderId: string, lines: object[], user = users.gudang) =>
  http(user, 'post', 'deliveries', { orderId, vehicle: 'K 1234 AB', notes: null, lines });
const line = (orderLineId: string, qty: string, balanceId: string | null = stock) => ({
  orderLineId,
  balanceId,
  qty,
});
const deliveryOf = (id: string, user = users.gudang) => get(`deliveries/${id}`, user);
const ship = (id: string, shipDate = DAY) =>
  command(`deliveries/${id}`, 'ship', { shipDate }, users.gudang);
const confirm = async (id: string, quantities: string[], more: object = {}, user = as.sela) => {
  const { lines } = await deliveryOf(id);
  return command(
    `deliveries/${id}`,
    'confirm',
    {
      receivedDate: DAY_AFTER,
      receiverName: 'Penerima',
      notes: null,
      lines: lines.map((row: { id: string }, index: number) => ({
        id: row.id,
        qtyAccepted: quantities[index],
      })),
      ...more,
    },
    user,
  );
};
/** Surat jalan yang sudah berangkat. */
const shipped = async (orderId: string, lines: object[]) => {
  const { id } = (await deliver(orderId, lines)).body;
  await ok(ship(id));
  return id as string;
};
const balance = (code: string) =>
  f.number(
    `select coalesce(sum(l.debit - l.credit), 0)::float8::text as n
       from finance.journal_line l join finance.account a on a.id = l.account_id
      where a.code = $1`,
    [code],
  );
const orderOf = (id: string, user = as.sela) => get(`sales-orders/${id}`, user);

/** 1.000 BOX seharga 300 di lot B-1 yang lolos QC. */
beforeEach(async () => {
  await f.query('update mdm.item set lot_control = true where id = $1', [item.BOX]);
  await f.receive('BOX', '1000', '300', { lotNo: 'B-1', locationId: loc['PRT-FG'] });
  lot = await f.number(`select id::text as n from inventory.item_lot where lot_no = 'B-1'`);
  stock = await balanceOf('PRT-FG');
});

describe('surat jalan', () => {
  it('dari draft sampai ditandatangani, dengan pendapatan dan HPP', async () => {
    const order = await confirmedOrder('600');
    expect((await get(`sales-orders/${order.id}`, users.gudang)).commands).toEqual(['deliver']);
    expect(await get(`deliveries/deliverable/${order.id}`, users.gudang)).toMatchObject([
      { orderLineId: order.line, balanceId: stock, lotNo: 'B-1', qtyLeft: '600' },
    ]);
    const created = await deliver(order.id, [line(order.line, '600')]);
    const year = String(new Date().getFullYear()).slice(2);
    expect(created.body.docNo).toBe(`${year}3210100001`);
    const { id } = created.body;
    // Stoknya langsung dipesan.
    expect((await deliver(order.id, [line(order.line, '1')])).body.code).toBe('DELIVERY_EXCEEDS');
    expect(
      await f.number(
        'select qty_reserved::float8::text as n from inventory.stock_balance where id = $1',
        [stock],
      ),
    ).toBe('600');
    expect(await balance('BELUMTAGIH')).toBe('0');

    await ok(ship(id));
    expect(await f.onHand('BOX', 'PRT-FG')).toBe('400');
    expect(await f.onHand('BOX', 'PRT-IN_TRANSIT')).toBe('600');
    expect(await balance('PENDAPATAN')).toBe('0');
    expect((await deliveryOf(id)).commands).toEqual([]);
    expect((await deliveryOf(id, as.sela)).commands).toEqual(['confirm']);

    await ok(confirm(id, ['600']));
    expect(await f.onHand('BOX', 'PRT-IN_TRANSIT')).toBe('0');
    // 600 x harga jual 400, dan 600 x harga pokok 300.
    expect(await balance('BELUMTAGIH')).toBe('240000');
    expect(await balance('PENDAPATAN')).toBe('-240000');
    expect(await balance('HPP')).toBe('180000');
    expect(await deliveryOf(id, as.sela)).toMatchObject({
      status: 'CONFIRMED',
      receivedDate: DAY_AFTER,
      receiverName: 'Penerima',
      lines: [{ qtyAccepted: '600', amount: '240000.00' }],
    });
    // Gudang tidak melihat nilainya.
    expect((await deliveryOf(id)).lines[0].amount).toBeNull();
    expect(await orderOf(order.id)).toMatchObject({
      status: 'CLOSED',
      lines: [{ qtyDelivered: '600' }],
      deliveries: [{ id, status: 'CONFIRMED' }],
    });
    await f.expectReconciled();
  });

  it('yang ditolak customer menjadi lot tersendiri yang ditahan, dan bisa dikirim lagi', async () => {
    const order = await confirmedOrder('600');
    const id = await shipped(order.id, [line(order.line, '600')]);
    expect((await confirm(id, ['600.1'])).body.code).toBe('ACCEPTED_EXCEEDS');
    await ok(confirm(id, ['450']));
    expect(await balance('PENDAPATAN')).toBe('-180000');
    expect(await balance('HPP')).toBe('135000');
    expect(await f.onHand('BOX', 'PRT-HOLD')).toBe('150');
    const { rows } = await f.query(
      `select lot_no, quality_status, source_lot_id from inventory.item_lot
        where item_id = $1 order by lot_no`,
      [item.BOX],
    );
    expect(rows).toEqual([
      { lot_no: 'B-1', quality_status: 'PASS', source_lot_id: null },
      {
        lot_no: expect.stringMatching(/^B-1-R\d{12}$/),
        quality_status: 'HOLD',
        source_lot_id: lot,
      },
    ]);
    // Barang di penahanan tidak bisa dikirim lagi, tetapi sisa SO-nya terbuka.
    const held = await balanceOf('PRT-HOLD');
    expect((await deliver(order.id, [line(order.line, '10', held)])).body.code).toBe(
      'BALANCE_UNKNOWN',
    );
    expect((await orderOf(order.id)).status).toBe('CONFIRMED');
    const second = await shipped(order.id, [line(order.line, '150')]);
    await ok(confirm(second, ['0']));
    expect(await balance('PENDAPATAN')).toBe('-180000');
    expect(await f.onHand('BOX', 'PRT-HOLD')).toBe('300');
    await f.expectReconciled();
  });

  it('hanya lot yang lolos QC, milik kita, dan di BU Sales Order', async () => {
    const order = await confirmedOrder('600');
    const code = async (balanceId: string | null) =>
      (await deliver(order.id, [line(order.line, '10', balanceId)])).body.code;
    await f.receive('BOX', '50', '300', { lotNo: 'B-1', locationId: loc['LEM-FG'] });
    expect(await code(await balanceOf('LEM-FG'))).toBe('BALANCE_UNKNOWN');
    await f.receive('BOX', '50', '300', { lotNo: 'B-1', locationId: loc['PRT-WIP_STAGING'] });
    expect(await code(await balanceOf('PRT-WIP_STAGING'))).toBe('BALANCE_UNKNOWN');
    await f.post([
      {
        txnType: 'MISC_IN',
        itemId: item.BOX!,
        qty: '5',
        locationId: loc['PRT-RM']!,
        lotNo: 'B-1',
        ownerCustomerId: other.customer!,
        reasonCodeId: f.reason.TOLLIN!,
        reference: 'SJ',
      },
    ]);
    expect(await code(await balanceOf('PRT-RM'))).toBe('BALANCE_UNKNOWN');
    expect(await code(null)).toBe('BALANCE_REQUIRED');
    await f.receive('TINTA', '5', '1', {});
    const ink = await f.number(
      `select id::text as n from inventory.stock_balance where item_id = $1`,
      [item.TINTA],
    );
    expect(await code(ink)).toBe('BALANCE_UNKNOWN');
    for (const status of ['QUARANTINE', 'HOLD', 'REWORK', 'REJECT']) {
      await f.query('update inventory.item_lot set quality_status = $2 where id = $1', [
        lot,
        status,
      ]);
      expect(await code(stock)).toBe('LOT_NOT_RELEASED');
      expect(await get(`deliveries/deliverable/${order.id}`, users.gudang)).toEqual([]);
    }
  });

  it('lot yang ditahan setelah dipesan tidak bisa berangkat', async () => {
    const order = await confirmedOrder('600');
    const { id } = (await deliver(order.id, [line(order.line, '10')])).body;
    await f.query(`update inventory.item_lot set quality_status = 'HOLD' where id = $1`, [lot]);
    expect((await ship(id)).body.code).toBe('LOT_NOT_RELEASED');
  });

  it('toleransi kirim lebih dan kurang per baris', async () => {
    const order = await confirmedOrder('600', { overPct: '5', underPct: '10' });
    expect((await deliver(order.id, [line(order.line, '630.1')])).body.code).toBe(
      'DELIVERY_EXCEEDS',
    );
    const { id: whole } = (await deliver(order.id, [line(order.line, '630')])).body;
    await ok(command(`deliveries/${whole}`, 'cancel', {}, users.gudang));
    expect(
      await f.number(
        'select qty_reserved::float8::text as n from inventory.stock_balance where id = $1',
        [stock],
      ),
    ).toBe('0');
    const close = () => command(`sales-orders/${order.id}`, 'close');
    const first = await shipped(order.id, [line(order.line, '539')]);
    expect((await close()).body.code).toBe('WRONG_STATUS');
    // Tombol yang pasti ditolak tidak ditawarkan.
    expect((await orderOf(order.id)).commands).not.toContain('cancel');
    await ok(confirm(first, ['539']));
    expect((await close()).body.code).toBe('DELIVERY_SHORT');
    expect((await orderOf(order.id)).commands).not.toContain('close');
    const second = await shipped(order.id, [line(order.line, '1')]);
    await ok(confirm(second, ['1']));
    expect((await orderOf(order.id)).commands).toContain('close');
    await ok(close());
    expect((await orderOf(order.id)).status).toBe('CLOSED');
    expect((await deliver(order.id, [line(order.line, '1')])).body.code).toBe('WRONG_STATUS');
  });

  it('dua baris SO dalam satu surat jalan dan dua surat jalan bersamaan', async () => {
    const order = await confirmedOrder('600');
    const results = await Promise.all(
      Array.from({ length: 5 }, () => deliver(order.id, [line(order.line, '200')])),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([201, 201, 201, 409, 409]);
    const [first] = results.filter(({ status }) => status === 201);
    await ok(command(`deliveries/${first!.body.id}`, 'cancel', {}, users.gudang));
    const { status } = await deliver(order.id, [line(order.line, '150'), line(order.line, '50')]);
    expect(status).toBe(201);
    expect(
      (await deliver(order.id, [line(order.line, '0.5'), line(order.line, '0.5')])).body.code,
    ).toBe('DELIVERY_EXCEEDS');
  });

  it('barang di jalan tidak bisa dipindah lewat transfer biasa', async () => {
    const order = await confirmedOrder('600');
    await shipped(order.id, [line(order.line, '600')]);
    const transit = await balanceOf('PRT-IN_TRANSIT');
    await expect(
      f.post([
        {
          txnType: 'TRANSFER_OUT',
          itemId: item.BOX!,
          lotId: lot,
          qty: '1',
          locationId: loc['PRT-IN_TRANSIT']!,
          to: { locationId: loc['PRT-FG']! },
        },
      ]),
    ).rejects.toThrow(/tidak cukup/);
    expect(transit).not.toBe('');
  });

  it('jasa tanpa stok mengakui pendapatan tanpa HPP', async () => {
    const quotation = await accepted();
    const id = await make(
      'sales-orders',
      s.orderBody('QUOTATION', quotation.id, [s.orderLine(quotation.line, '10')]),
    );
    await ok(command(`sales-orders/${id}`, 'confirm'));
    const [service] = (await orderOf(id)).lines;
    expect((await deliver(id, [line(service.id, '10')])).body.code).toBe('BALANCE_REQUIRED');
    const delivery = await shipped(id, [line(service.id, '10', null)]);
    await ok(confirm(delivery, ['10']));
    expect(await balance('PENDAPATAN')).toBe('-4000');
    expect(await balance('HPP')).toBe('0');
    expect((await orderOf(id)).status).toBe('CLOSED');
  });

  it('tanggal, status, dan kelengkapan baris diperiksa', async () => {
    const order = await confirmedOrder('600');
    const { id } = (await deliver(order.id, [line(order.line, '600')])).body;
    expect((await confirm(id, ['600'])).body.code).toBe('WRONG_STATUS');
    expect((await ship(id, '2099-01-01')).body.code).toBe('DATE_IN_FUTURE');
    expect((await command(`sales-orders/${order.id}`, 'cancel', { reason: 'x' })).body.code).toBe(
      'WRONG_STATUS',
    );
    await ok(ship(id));
    expect((await ship(id)).body.code).toBe('WRONG_STATUS');
    expect((await command(`deliveries/${id}`, 'cancel', {}, users.gudang)).body.code).toBe(
      'WRONG_STATUS',
    );
    expect((await confirm(id, ['1'], { receivedDate: '2099-01-01' })).body.code).toBe(
      'DATE_IN_FUTURE',
    );
    expect((await confirm(id, ['1'], { receivedDate: `${YEAR}-03-09` })).body.code).toBe(
      'DATE_BEFORE_SHIPPING',
    );
    expect(
      (
        await confirm(id, ['1'], {
          lines: [{ id: order.line, qtyAccepted: '1' }],
        })
      ).body.code,
    ).toBe('LINES_INVALID');
    const lem = await f.user('selalem', ['SALES'], ['LEM']);
    await http(lem, 'get', `deliveries/${id}`).expect(404);
    await ok(confirm(id, ['600']));
    expect((await confirm(id, ['600'])).body.code).toBe('WRONG_STATUS');
  });
});

describe('lot yang ditolak customer', () => {
  it('tetap bisa dikerjakan ulang, karena menunjuk lot asalnya', async () => {
    await s.boxRecipes();
    const opan = await f.user('opan', ['PRODUCTION_OPERATOR'], ['PRT']);
    const job = await make('jobs', s.jobBody({ itemId: item.BOX, qty: '100' }), as.ppic);
    await s.approveJob(job);
    const { operations } = await get(`jobs/${job}/production`);
    await http(opan, 'post', `jobs/${job}/reports`, {
      operationId: operations.at(-1).id,
      reportDate: DAY,
      shift: 1,
      qtyGood: '100',
      qtyReject: '0',
      machineHours: '0',
      labourHours: '0',
      notes: null,
      sideOutputs: [],
    }).expect(201);
    await ok(
      http(users.gudang, 'post', `jobs/${job}/outputs`, {
        version: (await get(`jobs/${job}`)).version,
        qty: '100',
        lotNo: 'B-9',
        locationId: loc['PRT-FG'],
        binId: null,
      }),
    );
    const order = await confirmedOrder('100');
    const today = await f.number(`select (now() at time zone 'Asia/Jakarta')::date::text as n`);
    const { id } = (
      await deliver(order.id, [line(order.line, '100', await balanceOf('PRT-FG', 'B-9'))])
    ).body;
    await ok(ship(id, today));
    await ok(confirm(id, ['60'], { receivedDate: today }));
    const held = await f.number(
      `select id::text as n from inventory.item_lot where source_lot_id is not null`,
    );
    await f.query(`update inventory.item_lot set quality_status = 'REWORK' where id = $1`, [held]);
    const rework = await make(
      'jobs',
      s.jobBody({ source: 'REWORK', sourceLineId: held, qty: '40' }),
      as.ppic,
    );
    expect((await get(`jobs/${rework}`)).origin.id).toBe(job);
  });
});

describe('menutup SO yang kirimannya kurang', () => {
  const reason = { reason: 'Customer berhenti memesan' };
  const request = (id: string, user = as.sela) =>
    command(`sales-orders/${id}`, 'close-short', reason, user);

  it('hanya dengan persetujuan Direktur, dan sisanya berhenti di situ', async () => {
    const order = await confirmedOrder('600', { underPct: '10' });
    const sent = await shipped(order.id, [line(order.line, '200')]);
    expect((await request(order.id)).body.message).toMatch(/surat jalan/);
    expect((await orderOf(order.id)).commands).not.toContain('closeShort');
    await ok(confirm(sent, ['200']));
    expect((await orderOf(order.id)).commands).toEqual(['closeShort', 'job']);
    expect((await get(`sales-orders/${order.id}`, users.gudang)).commands).toEqual(['deliver']);
    await ok(request(order.id));

    // Selama menunggu, tidak ada yang bisa mengubah sisanya.
    expect(await orderOf(order.id)).toMatchObject({
      status: 'CONFIRMED',
      closeReason: reason.reason,
      commands: ['withdrawClose'],
    });
    expect((await get(`sales-orders/${order.id}`, users.gudang)).commands).toEqual([]);
    expect((await deliver(order.id, [line(order.line, '1')])).body.message).toMatch(/Direktur/);
    expect((await request(order.id)).body.message).toMatch(/Direktur/);
    expect((await command(`sales-orders/${order.id}`, 'cancel', reason)).status).toBe(409);
    const [waiting] = (await http(as.dira, 'get', 'approvals/inbox')).body;
    expect(waiting).toMatchObject({ docType: 'CS', docId: order.id });

    await ok(f.approve(order.id, as.dira));
    const closed = await orderOf(order.id);
    expect(closed).toMatchObject({
      status: 'CLOSED',
      closeReason: reason.reason,
      commands: [],
      approvals: [{ status: 'APPROVED' }],
    });
    expect(closed.lines[0].qtyDelivered).toBe('200');
    expect((await deliver(order.id, [line(order.line, '1')])).body.code).toBe('WRONG_STATUS');
  });

  it('nilai yang diputuskan Direktur adalah yang batal dikirim', async () => {
    const order = await confirmedOrder('600');
    const { lines } = await orderOf(order.id);
    await ok(confirm(await shipped(order.id, [line(order.line, '200')]), ['200']));
    await ok(request(order.id));
    const [{ amount }] = (await http(as.dira, 'get', 'approvals/inbox')).body;
    expect(Number(amount)).toBe(400 * Number(lines[0].unitPrice));
  });

  it('ditolak atau ditarik berarti bisa dikirim lagi', async () => {
    const order = await confirmedOrder('600');
    // Yang belum tersentuh cukup dibatalkan.
    expect((await request(order.id)).body.message).toMatch(/dibatalkan/);
    expect((await orderOf(order.id)).commands).toEqual(['cancel', 'job']);
    await ok(confirm(await shipped(order.id, [line(order.line, '200')]), ['200']));
    await ok(request(order.id));
    const { decidableStepId, commands } = await orderOf(order.id, as.dira);
    expect(commands).toEqual([]);
    const reject = `approvals/steps/${decidableStepId}/reject`;
    await ok(http(as.dira, 'post', reject, { reason: 'Tagih dulu' }));
    expect(await orderOf(order.id)).toMatchObject({ status: 'CONFIRMED', closeReason: null });
    await ok(request(order.id));
    await ok(command(`sales-orders/${order.id}`, 'withdraw-close'));
    expect((await orderOf(order.id)).closeReason).toBeNull();
    await shipped(order.id, [line(order.line, '1')]);
  });

  it('yang masih di dalam toleransi langsung ditutup, tanpa Direktur', async () => {
    const order = await confirmedOrder('600', { underPct: '10' });
    await ok(confirm(await shipped(order.id, [line(order.line, '540')]), ['540']));
    expect((await request(order.id)).body.message).toMatch(/toleransi/);
    expect((await orderOf(order.id)).commands).toEqual(['close', 'job']);
  });

  it('menunggu Job-nya selesai atau dibatalkan, juga saat diputuskan', async () => {
    const order = await confirmedOrder('600');
    await s.boxRecipes();
    const body = s.jobBody({
      source: 'SALES_ORDER',
      sourceLineId: order.line,
      itemId: null,
      qty: '600',
    });
    const job = await make('jobs', body, as.ppic);
    const { body: refused } = await request(order.id);
    expect(refused).toMatchObject({ code: 'WRONG_STATUS', message: expect.stringMatching(/Job/) });
    const status = (value: string) =>
      f.query('update production.job set status = $2 where id = $1', [job, value]);
    expect((await orderOf(order.id)).commands).toEqual(['job']);
    await status('COMPLETED');
    expect((await orderOf(order.id)).commands).toEqual(['closeShort', 'job']);
    await ok(request(order.id));
    const second = await http(as.ppic, 'post', 'jobs', body);
    expect(second.body.message).toMatch(/Direktur/);
    await status('IN_PROGRESS');
    expect((await f.approve(order.id, as.dira)).body.code).toBe('WRONG_STATUS');
    expect((await orderOf(order.id)).status).toBe('CONFIRMED');
    await status('COMPLETED');
    await ok(f.approve(order.id, as.dira));
    expect((await request(order.id)).body.code).toBe('WRONG_STATUS');
  });
});
