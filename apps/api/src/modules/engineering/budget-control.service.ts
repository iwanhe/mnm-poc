import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import { wrongStatus } from '../../platform/documents/documents.service.js';
import type { ProjectCostType } from './project-budgets.dto.js';

type Amount = InstanceType<typeof Decimal>;

export interface CostControlRow {
  wbsId: string;
  code: string;
  name: string;
  costType: ProjectCostType;
  budget: Amount;
  committed: Amount;
  inStock: Amount;
  actual: Amount;
  available: Amount;
}

/** Pemeriksaan anggaran proyek untuk semua modul yang menambah biayanya (REQ-20.5). */
@Injectable()
export class BudgetControl {
  /**
   * Menjalankan perubahan yang bisa menambah biaya atau commitment, lalu membatalkannya bila
   * anggaran pekerjaan ini menjadi kurang. Proyeknya terkunci, jadi dua dokumen bersamaan
   * bergantian. Yang mengurangi tetap boleh, walau anggarannya sudah terlampaui.
   */
  async guard<T>(
    tx: Tx,
    wbsIds: (string | null | undefined)[],
    change: () => Promise<T>,
  ): Promise<T> {
    const ids = [...new Set(wbsIds.filter((id) => id != null))];
    if (ids.length === 0) return change();
    const projects = await tx.$queryRaw<{ projectNo: string; status: string }[]>`
      select project_no as "projectNo", status from engineering.project
       where id in (select project_id from engineering.wbs where id = any(${ids}::uuid[]))
       order by id for update`;
    const closed = projects.find(({ status }) => status !== 'ACTIVE');
    if (closed) throw wrongStatus(`Proyek ${closed.projectNo} sedang tidak berjalan`);

    const before = new Map((await this.rows(tx, ids)).map((row) => [keyOf(row), row.available]));
    const result = await change();
    for (const row of await this.rows(tx, ids)) {
      const { available, code, name, costType } = row;
      if (available.isNegative() && available.lessThan(before.get(keyOf(row)) ?? 0)) {
        throw new ConflictException({
          code: 'BUDGET_EXCEEDED',
          message:
            `Anggaran ${LABELS[costType]} untuk ${code} ${name} kurang ` +
            `Rp${rupiah(available.abs())}. Ajukan revisi anggaran dulu.`,
        });
      }
    }
    return result;
  }

  /** Pekerjaan tingkat terbawah di proyek yang berjalan, di BU ini. */
  async requireWbs(tx: Tx, id: string, businessUnitId: string): Promise<void> {
    const wbs = await tx.wbs.findFirst({
      where: { id, children: { none: {} }, project: { status: 'ACTIVE', businessUnitId } },
    });
    if (!wbs) {
      throw new BadRequestException({
        code: 'WBS_INVALID',
        message: 'Pilih pekerjaan tingkat terbawah di proyek yang berjalan, di BU yang sama',
      });
    }
  }

  async ofProject(tx: Tx, projectId: string): Promise<CostControlRow[]> {
    const wbs = await tx.wbs.findMany({ where: { projectId }, select: { id: true } });
    return this.rows(
      tx,
      wbs.map(({ id }) => id),
    );
  }

  private rows(tx: Tx, wbsIds: string[]): Promise<CostControlRow[]> {
    return tx.$queryRaw<CostControlRow[]>`
      select c.wbs_id as "wbsId", w.code, w.name, c.cost_type as "costType", c.budget, c.committed,
             c.in_stock as "inStock", c.actual, c.available
        from engineering.cost_control c join engineering.wbs w on w.id = c.wbs_id
       where c.wbs_id = any(${wbsIds}::uuid[])`;
  }
}

const LABELS: Record<ProjectCostType, string> = {
  MATERIAL: 'material',
  SUBCON: 'subkon',
  LABOUR: 'tenaga kerja',
  MACHINE: 'mesin',
  OVERHEAD: 'overhead',
};

const keyOf = ({ wbsId, costType }: CostControlRow) => `${wbsId}/${costType}`;

const rupiah = (amount: Amount) =>
  new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(amount.toNumber());
