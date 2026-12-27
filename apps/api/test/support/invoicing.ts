import { beforeEach } from 'vitest';
import type { selling } from './sales.ts';
import type { stockFixture } from './stock-fixture.ts';
import { DAY } from './stock-fixture.ts';

/** Faktur customer di atas `selling`, dengan stok BOX yang siap dikirim. */
export function invoicing(f: ReturnType<typeof stockFixture>, s: ReturnType<typeof selling>) {
  const { http, item, users, other, insert } = f;
  const { as, get, make, command, ok, confirmedOrder } = s;
  const tax: Record<string, string> = {};

  beforeEach(async () => {
    const account = await insert('finance.account', {
      code: 'PPNK',
      name: 'PPN keluaran',
      type: 'LIABILITY',
    });
    tax.out = await insert('finance.tax_rate', {
      code: 'PPNK11',
      name: 'PPN keluaran',
      kind: 'VAT_OUTPUT',
      rate: '11',
      account_id: account,
    });
    await f.receive('BOX', '1000', '300', { locationId: f.loc['PRT-FG'] });
  });

  /** Surat jalan BOX seharga 400 yang sudah ditandatangani customer; hasilnya id-nya. */
  const delivered = async (qty: string, taken = qty): Promise<string> => {
    const order = await confirmedOrder(qty);
    const balanceId = await f.number(
      `select id::text as n from inventory.stock_balance where item_id = $1 and location_id = $2`,
      [item.BOX, f.loc['PRT-FG']],
    );
    const id = await make(
      'deliveries',
      {
        orderId: order.id,
        vehicle: null,
        notes: null,
        lines: [{ orderLineId: order.line, balanceId, qty }],
      },
      users.gudang,
    );
    await ok(command(`deliveries/${id}`, 'ship', { shipDate: DAY }, users.gudang));
    const { lines } = await get(`deliveries/${id}`);
    await ok(
      command(`deliveries/${id}`, 'confirm', {
        receivedDate: DAY,
        receiverName: 'Penerima',
        notes: null,
        lines: [{ id: lines[0].id, qtyAccepted: taken }],
      }),
    );
    return id;
  };

  const body = (kind: string, sourceIds: string[], more: object = {}) => ({
    kind,
    sourceIds,
    invoiceDate: DAY,
    paymentTermId: other.term,
    taxInvoiceNo: null,
    vatRateId: null,
    vatAmount: null,
    notes: null,
    ...more,
  });
  const create = (content: object, user = users.fina) =>
    http(user, 'post', 'customer-invoices', content);
  const invoice = (kind: string, sourceIds: string[], more: object = {}): Promise<string> =>
    make('customer-invoices', body(kind, sourceIds, more), users.fina);
  const billable = (user = users.fina) => get('billable-documents', user);
  const detail = (id: string, user = users.fina) => get(`customer-invoices/${id}`, user);
  const cancel = async (id: string, user = users.fina) =>
    command(`customer-invoices/${id}`, 'cancel', { reason: 'Salah' }, user);

  /** Sisa piutang di buku pembantu harus sama dengan di GL. */
  const receivables = async () => {
    const ledger = await f.number(
      `select coalesce(sum(outstanding), 0)::float8::text as n from finance.customer_invoice_balance`,
    );
    return [Number(ledger), Number(await f.balanceOf('PIUTANG'))];
  };

  return { as, tax, delivered, body, create, invoice, billable, detail, cancel, receivables };
}
