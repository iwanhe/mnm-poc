import type { Client } from 'pg';

/** Menambah satu baris langsung di database dan mengembalikan id-nya. Nama kolom apa adanya. */
export const rowInserter =
  (admin: () => Client, organizationId: string) =>
  async (table: string, values: Record<string, unknown>): Promise<string> => {
    const row = { organization_id: organizationId, ...values };
    const columns = Object.keys(row);
    const { rows } = await admin().query<{ id: string }>(
      `insert into ${table} (${columns.join(', ')})
       values (${columns.map((_, index) => `$${index + 1}`).join(', ')}) returning id`,
      Object.values(row),
    );
    return rows[0]!.id;
  };
