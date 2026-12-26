import { Client } from 'pg';

export interface ReconciliationResult {
  businessUnit: string;
  difference: string;
  qtyMismatches: number;
  matched: boolean;
}

/** Menyimpan hasil hari ini di riwayat, lalu mengembalikannya. Data stok dan GL tidak diubah. */
export async function reconcileStock(
  connectionString: string,
  organizationId: string,
): Promise<ReconciliationResult[]> {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query('begin');
    await client.query(`select set_config('app.organization_id', $1, true)`, [organizationId]);
    const { rows } = await client.query<ReconciliationResult>(`
      with checked as materialized (select * from reporting.stock_gl_reconciliation),
      saved as (
        insert into finance.stock_reconciliation
          (organization_id, business_unit_id, ledger_value, valuation_value, gl_value, qty_mismatches)
        select organization_id, business_unit_id, ledger_value, valuation_value, gl_value,
               qty_mismatches
          from checked)
      select business_unit as "businessUnit", difference::text, qty_mismatches as "qtyMismatches",
             difference = 0 and qty_mismatches = 0 as matched
        from checked order by business_unit`);
    await client.query('commit');
    return rows;
  } finally {
    // Transaksi yang belum selesai batal dengan sendirinya.
    await client.end();
  }
}
