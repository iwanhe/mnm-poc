import type { Tx } from '../../platform/db/db.service.js';

/** Urutan menurut angka, jadi `1.10` sesudah `1.9`. */
export function compareCodes(a: string, b: string): number {
  const [left, right] = [a.split('.').map(Number), b.split('.').map(Number)];
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (left[index] ?? -1) - (right[index] ?? -1);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** Pekerjaan di tingkat terbawah proyek ini: satu-satunya tempat BOQ, anggaran, dan biaya. */
export const leavesOf = async (tx: Tx, projectId: string): Promise<Set<string>> => {
  const rows = await tx.wbs.findMany({
    where: { projectId, children: { none: {} } },
    select: { id: true },
  });
  return new Set(rows.map(({ id }) => id));
};

/** Proyek berjalan yang diperkirakan rugi, untuk ditandai di daftar proyek. */
export async function losingProjects(tx: Tx, ids: string[]): Promise<Set<string>> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    select p.id from engineering.project p join engineering.wbs_forecast f on f.project_id = p.id
     where p.id = any(${ids}::uuid[]) group by p.id, p.contract_value
    having sum(f.eac) > p.contract_value`;
  return new Set(rows.map(({ id }) => id));
}
