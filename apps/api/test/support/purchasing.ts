import { beforeEach, expect } from 'vitest';
import type { stockFixture } from './stock-fixture.ts';
import type { SignedInUser } from './test-users.ts';

type Buyers = Record<'dewi' | 'spv' | 'dira' | 'proc', SignedInUser>;

/** Pengguna dan langkah pembelian sampai PO disetujui, di atas `stockFixture`. */
export function purchasing(f: ReturnType<typeof stockFixture>) {
  const { http, item, users, dept, other } = f;
  const as = {} as Buyers;

  beforeEach(async () => {
    as.dewi = await f.user('dewi', ['DEPT_USER'], ['PRT']);
    as.spv = await f.user('supri', ['DEPT_SUPERVISOR'], ['PRT']);
    as.dira = await f.user('dira', ['DIRECTOR'], ['PRT']);
    as.proc = await f.user('proc', ['PROCUREMENT'], ['PRT', 'LEM']);
    await f.join(as.dewi, 'PRT');
    await f.join(as.spv, 'PRT');
  });

  const get = async (path: string, user = as.proc) =>
    (await http(user, 'get', path).expect(200)).body;
  const make = async (path: string, body: object, user = as.proc): Promise<string> => {
    const response = await http(user, 'post', path, body);
    expect(response.body).toMatchObject({ id: expect.any(String) });
    return response.body.id;
  };
  const command = async (path: string, name: string, body: object = {}, user = as.proc) =>
    http(user, 'post', `${path}/${name}`, { version: (await get(path, user)).version, ...body });
  const ok = async (sending: Promise<{ status: number; body: unknown }>) => {
    const { status, body } = await sending;
    expect({ status, body }).toEqual({ status: 204, body: {} });
  };

  /** PR yang sudah disetujui supervisor; hasilnya id PR dan id barisnya menurut kode item. */
  const requisition = async (lines: [code: string, qty: string, price?: string][]) => {
    const id = await make(
      'purchase-requisitions',
      {
        departmentId: dept.PRT,
        warehouseId: other['WH-PRT'],
        needDate: '2027-01-15',
        purpose: 'Stok',
        lines: lines.map(([code, qty, estPrice = '1000']) => ({
          itemId: item[code],
          qty,
          estPrice,
          notes: null,
        })),
      },
      as.dewi,
    );
    await ok(command(`purchase-requisitions/${id}`, 'submit', {}, as.dewi));
    await ok(f.approve(id, as.spv));
    const detail = await get(`purchase-requisitions/${id}`);
    return {
      id,
      line: (code: string): string =>
        detail.lines.find((row: { item: { id: string } }) => row.item.id === item[code]).id,
    };
  };

  const orderBody = (
    lines: { requisitionLineId: string; qty: string; unitPrice: string }[],
    more: object = {},
  ) => ({
    vendorId: other.vendor,
    paymentTermId: other.term,
    expectedDate: '2027-01-20',
    vendorReason: 'Langganan',
    notes: null,
    lines,
    ...more,
  });

  const approveOrder = async (id: string) => {
    await ok(command(`purchase-orders/${id}`, 'submit'));
    await ok(f.approve(id, users.fina));
  };

  /** Commitment yang masih terbuka: milik PR, lalu milik PO. */
  const commitments = async () =>
    JSON.parse(
      await f.number(`select json_build_array(
        coalesce(sum(open_amount) filter (where source_type = 'PR'), 0)::float8,
        coalesce(sum(open_amount) filter (where source_type = 'PO'), 0)::float8)::text as n
        from procurement.commitment`),
    );

  return { as, get, make, command, ok, requisition, orderBody, approveOrder, commitments };
}
