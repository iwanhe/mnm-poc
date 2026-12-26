import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../../platform/audit/audit.service.js';
import { readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { constantSql, empty, join, sql } from '../../platform/db/sql.js';
import { today } from '../../platform/documents/documents.service.js';
import { toCsv } from './report-csv.js';
import { type ReportColumn, type ReportDefinition, REPORTS } from './report-definitions.js';
import type { ReportDto, ReportQuery, ReportSummaryDto } from './reports.dto.js';

/** Lebih dari ini, filenya terlalu besar untuk dibuka dengan nyaman. */
const EXPORT_LIMIT = 50_000;

type Filters = Pick<ReportQuery, 'search' | 'businessUnitId' | 'from' | 'to'>;

/**
 * Menjalankan laporan dari definisinya. Nama view dan kolom hanya berasal dari kode; semua isian
 * user dikirim sebagai parameter.
 */
@Injectable()
export class ReportsService {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  available(ctx: ActorContext): ReportSummaryDto[] {
    const permissions = permissionsOf(ctx.roles);
    return Object.entries(REPORTS)
      .filter(([, { permission }]) => permissions.includes(permission))
      .map(([key, { title, description }]) => ({ key, title, description }));
  }

  run(tx: Tx, ctx: ActorContext, key: string, query: ReportQuery): Promise<ReportDto> {
    const { page, pageSize, ...filters } = query;
    return this.load(tx, ctx, key, filters, pageSize, (page - 1) * pageSize);
  }

  /** Isi yang sama dengan di layar, tanpa halaman. Setiap ekspor tercatat di audit. */
  async export(
    tx: Tx,
    ctx: ActorContext,
    key: string,
    filters: Filters,
  ): Promise<{ filename: string; content: string }> {
    const report = await this.load(tx, ctx, key, filters, EXPORT_LIMIT, 0);
    if (report.total > EXPORT_LIMIT) {
      throw new BadRequestException({
        code: 'EXPORT_TOO_LARGE',
        message: `Hasilnya ${report.total} baris, maksimal ${EXPORT_LIMIT}. Persempit filternya.`,
      });
    }
    const applied = Object.fromEntries(Object.entries(filters).filter(([, value]) => value));
    await this.audit.record(tx, ctx, {
      action: 'report.exported',
      actorUserId: ctx.userId,
      entityType: 'report',
      details: { key, rows: report.total, filters: applied },
    });
    return {
      filename: `${key}-${await today(tx)}.csv`,
      content: toCsv(report, filters),
    };
  }

  private async load(
    tx: Tx,
    ctx: ActorContext,
    key: string,
    filters: Filters,
    limit: number,
    offset: number,
  ): Promise<ReportDto> {
    const report = Object.hasOwn(REPORTS, key) ? REPORTS[key] : undefined;
    if (!report) {
      throw new NotFoundException({
        code: 'REPORT_NOT_FOUND',
        message: 'Laporan tidak ditemukan',
      });
    }
    const permissions = permissionsOf(ctx.roles);
    if (!permissions.includes(report.permission)) {
      throw new ForbiddenException({
        code: 'REPORT_FORBIDDEN',
        message: 'Anda tidak punya hak untuk melihat laporan ini',
      });
    }
    const columns = report.columns.filter(
      ({ permission }) => !permission || permissions.includes(permission),
    );
    const units = await tx.businessUnit.findMany({
      where: {
        AND: [
          { id: readableBusinessUnits(ctx) },
          filters.businessUnitId && !report.allUnits ? { id: filters.businessUnitId } : {},
        ],
      },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    const source = sourceOf(
      report,
      filters,
      units.map(({ id }) => id),
    );
    const cells = join(columns.map(cellOf));
    const sums = join(
      columns.map(({ name, total }) =>
        total ? sql`trim_scale(coalesce(sum(${constantSql(name)}), 0))::text` : sql`null::text`,
      ),
    );
    // Satu perintah, supaya isi dan jumlahnya berasal dari saat yang sama. `having true` menjaga
    // jumlahnya tetap satu baris, juga bila tidak ada kolom yang dijumlahkan.
    const [result] = await tx.$queryRaw<
      { asOf: Date; total: number; totals: (string | null)[]; rows: (string | null)[][] }[]
    >`
      with source as materialized (select r.* ${source})
      select now() as "asOf",
             (select count(*)::int from source) as total,
             (select json_build_array(${sums}) from source having true) as totals,
             coalesce((select json_agg(page.cells) from (
               select json_build_array(${cells}) as cells from source
                order by ${constantSql(report.order)} limit ${limit} offset ${offset}
             ) page), '[]') as rows`;
    const { asOf, total, totals, rows } = result!;
    return {
      key,
      title: report.title,
      description: report.description,
      asOf,
      businessUnits: units.map(({ name }) => name),
      hasPeriod: Boolean(report.period),
      hasUnits: !report.allUnits,
      columns: columns.map(({ label, type = 'text' }) => ({ label, type })),
      rows: rows.map((row) =>
        row.map((cell, index) => (cell && columns[index]!.labels?.[cell]) ?? cell),
      ),
      totals,
      total,
    };
  }
}

function sourceOf(report: ReportDefinition, filters: Filters, unitIds: string[]) {
  const { search, from, to } = filters;
  const pattern = `%${(search ?? '').replace(/[\\%_]/g, '\\$&')}%`;
  const period = report.period && constantSql(`(${report.period})::date`);
  const conditions = [
    ...(report.allUnits ? [] : [sql`r.business_unit_id = any(${unitIds}::uuid[])`]),
    ...(search
      ? [
          sql`(${join(
            report.search.map((column) => sql`r.${constantSql(column)} ilike ${pattern}`),
            ' or ',
          )})`,
        ]
      : []),
    ...(period && from ? [sql`${period} >= ${from}::date`] : []),
    ...(period && to ? [sql`${period} <= ${to}::date`] : []),
  ];
  return sql`from ${constantSql(report.view)} r
    ${conditions.length > 0 ? sql`where ${join(conditions, ' and ')}` : empty}`;
}

/** Semua isi dikirim sebagai teks, supaya angka tidak dibulatkan. */
function cellOf({ name, type = 'text' }: ReportColumn) {
  const column = constantSql(name);
  switch (type) {
    case 'number':
    case 'money':
      return sql`trim_scale(${column}::numeric)::text`;
    case 'datetime':
      return sql`to_char(${column} at time zone 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI')`;
    case 'flag':
      return sql`case when ${column} then 'Ya' else 'Tidak' end`;
    default:
      return sql`${column}::text`;
  }
}
