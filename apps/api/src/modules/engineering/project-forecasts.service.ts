import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { additionsOf } from './contract-additions.js';
import { type Permission, permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import {
  documentNotFound,
  DocumentsService,
  today,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { rupiah } from '../../platform/money/amounts.js';
import type { ProjectForecastDto, SaveEstimateDto } from './project-forecasts.dto.js';
import { provisionOf } from './project-completion.js';
import { notLeaf } from './projects.service.js';
import { compareCodes } from './wbs.js';

type Amount = InstanceType<typeof Decimal>;

interface ForecastRow {
  wbsId: string;
  code: string;
  name: string;
  budget: Amount;
  actual: Amount;
  committed: Amount;
  eac: Amount;
}

const ZERO = new Decimal(0);

/** Perkiraan biaya akhir (EAC), tanda rugi, dan penutupan proyek (REQ-21.4 sampai 21.6). */
@Injectable()
export class ProjectForecasts {
  constructor(@Inject(DocumentsService) private readonly documents: DocumentsService) {}

  async ofProject(tx: Tx, ctx: ActorContext, projectId: string): Promise<ProjectForecastDto> {
    const project = await tx.project.findFirst({
      where: { id: projectId, businessUnitId: readableBusinessUnits(ctx) },
      include: {
        projectEstimates: {
          include: { lines: true, creator: { select: { displayName: true } } },
          orderBy: { period: 'desc' },
        },
      },
    });
    if (!project) throw documentNotFound();
    const { contractValue, businessUnitId, status } = project;
    const additions = await additionsOf(tx, projectId);
    const month = monthOf(await today(tx));
    const rows = await forecastOf(tx, projectId);
    const total = (name: 'budget' | 'actual' | 'committed' | 'eac') =>
      sumOf(rows, (row) => row[name]);
    const actual = total('actual');
    const eac = total('eac');
    const margin = contractValue.minus(eac);
    const allowed = (permission: Permission) =>
      status === 'ACTIVE' &&
      ctx.buIds.includes(businessUnitId) &&
      permissionsOf(ctx.roles).includes(permission);
    const canClose = allowed('project.close');
    return {
      contractValue: contractValue.toFixed(2),
      budget: total('budget').toFixed(2),
      actual: actual.toFixed(2),
      committed: total('committed').toFixed(2),
      remaining: sumOf(rows, remainingOf).toFixed(2),
      eac: eac.toFixed(2),
      margin: margin.toFixed(2),
      provision: provisionOf(contractValue, actual, eac).toFixed(2),
      outdated:
        status === 'ACTIVE' &&
        !project.projectEstimates.some(({ period }) => isoDate(period) === month),
      lines: rows.map((row) => ({
        wbsId: row.wbsId,
        code: row.code,
        name: row.name,
        budget: row.budget.toFixed(2),
        actual: row.actual.toFixed(2),
        committed: row.committed.toFixed(2),
        remaining: remainingOf(row).toFixed(2),
        eac: row.eac.toFixed(2),
      })),
      history: project.projectEstimates.map((estimate) => {
        const then = sumOf(estimate.lines, (line) => line.eac);
        const period = isoDate(estimate.period);
        // Tambahan yang diterima setelah bulan itu belum menjadi nilai kontraknya.
        const later = additions.filter(
          ({ acceptedOn }) => acceptedOn.slice(0, 7) > period.slice(0, 7),
        );
        return {
          period,
          eac: then.toFixed(2),
          margin: contractValue
            .minus(sumOf(later, ({ amount }) => amount))
            .minus(then)
            .toFixed(2),
          createdBy: estimate.creator.displayName,
          updatedAt: estimate.updatedAt,
        };
      }),
      canEstimate: allowed('project.manage'),
      canClose,
      blockers: status === 'ACTIVE' ? await blockersOf(tx, projectId) : [],
    };
  }

  /** Satu perkiraan per bulan. Mengisi lagi di bulan yang sama menggantinya. */
  async save(
    tx: Tx,
    ctx: ActorContext,
    projectId: string,
    { version, lines }: SaveEstimateDto,
  ): Promise<void> {
    await this.lock(tx, ctx, projectId, version);
    const rows = await forecastOf(tx, projectId);
    const given = new Map(lines.map(({ wbsId, remaining }) => [wbsId, new Decimal(remaining)]));
    if (given.size < lines.length) {
      throw invalid('LINE_DUPLICATE', 'Satu pekerjaan hanya boleh satu baris');
    }
    if (lines.some(({ wbsId }) => !rows.some((row) => row.wbsId === wbsId))) throw notLeaf();
    const missing = rows.find(({ wbsId }) => !given.has(wbsId));
    if (missing) {
      throw invalid('LINE_MISSING', `Isi juga perkiraan sisa ${missing.code} ${missing.name}`);
    }
    const { organizationId, userId } = ctx;
    const period = new Date(monthOf(await today(tx)));
    const { id } = await tx.projectEstimate.upsert({
      where: { organizationId_projectId_period: { organizationId, projectId, period } },
      create: { organizationId, projectId, period, createdBy: userId },
      update: { createdBy: userId, version: { increment: 1 } },
    });
    await tx.projectEstimateLine.deleteMany({ where: { projectEstimateId: id } });
    await tx.projectEstimateLine.createMany({
      data: rows
        .map(({ wbsId, actual, committed }) => {
          const remaining = given.get(wbsId)!;
          return { wbsId, remaining, eac: actual.plus(committed).plus(remaining) };
        })
        .filter(({ eac }) => !eac.isZero())
        .map((line) => ({ ...line, organizationId, projectEstimateId: id })),
    });
    await tx.project.update({ where: { id: projectId }, data: { version: { increment: 1 } } });
    await this.documents.record(tx, ctx, 'project', 'estimated', projectId, {
      period: isoDate(period),
      remaining: sumOf([...given.values()], (amount) => amount).toFixed(2),
    });
  }

  /** Ditutup Finance, karena sejak ini biaya proyeknya tidak bisa dicatat lagi. */
  async close(tx: Tx, ctx: ActorContext, projectId: string, version: number): Promise<void> {
    await this.lock(tx, ctx, projectId, version);
    const blockers = await blockersOf(tx, projectId);
    if (blockers.length > 0) {
      throw new ConflictException({ code: 'PROJECT_NOT_READY', message: blockers.join(' ') });
    }
    await tx.project.update({
      where: { id: projectId },
      data: { status: 'CLOSED', version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'project', 'closed', projectId);
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    await this.documents.lock(tx, 'project', id, version);
    const project = await tx.project.findUniqueOrThrow({ where: { id } });
    assertCanActIn(ctx, project.businessUnitId);
    if (project.status !== 'ACTIVE') throw wrongStatus('Proyek ini sedang tidak berjalan');
  }
}

async function forecastOf(tx: Tx, projectId: string): Promise<ForecastRow[]> {
  const rows = await tx.$queryRaw<ForecastRow[]>`
    select wbs_id as "wbsId", code, name, budget, actual, committed, eac
      from engineering.wbs_forecast where project_id = ${projectId}::uuid`;
  return rows.sort((a, b) => compareCodes(a.code, b.code));
}

/** Rekonsiliasi operasional, komersial, dan keuangan sebelum proyek ditutup. */
async function blockersOf(tx: Tx, projectId: string): Promise<string[]> {
  const [row] = await tx.$queryRaw<
    {
      orders: string | null;
      budgets: number;
      claims: string | null;
      additions: string | null;
      unfinished: string | null;
      unbilled: string | null;
      undivided: boolean;
      committed: Amount;
      gap: Amount;
    }[]
  >`
    with w as (select id, code, name, contract_amount from engineering.wbs
                where project_id = ${projectId}::uuid)
    select (select string_agg(o.wo_no, ', ' order by o.wo_no) from engineering.work_order o
             where o.wbs_id in (select id from w) and o.status not in ('COMPLETED', 'CANCELLED'))
             as orders,
           (select count(*)::int from engineering.budget b
             where b.project_id = ${projectId}::uuid and b.status = 'SUBMITTED') as budgets,
           (select string_agg(c.claim_no, ', ') from engineering.progress_claim c
             where c.project_id = ${projectId}::uuid and c.status not in ('ACCEPTED', 'CANCELLED'))
             as claims,
           (select string_agg(q.quotation_no, ', ' order by q.quotation_no) from sales.quotation q
             where q.additional_project_id = ${projectId}::uuid
               and q.status in ('SUBMITTED', 'SENT')) as additions,
           (select string_agg(b.doc_no, ', ' order by b.doc_no) from finance.billable_document b
             where b.project_id = ${projectId}::uuid and b.kind = 'PROGRESS'
            -- Koreksi turun dan naik yang saling menghapus tidak menyisakan tagihan.
            having sum(b.amount + b.retention_amount) <> 0) as unbilled,
           (select string_agg(w.code || ' ' || w.name, ', ' order by w.code) from w
             where w.contract_amount > 0 and coalesce((
               select l.pct from engineering.progress_claim_line l
                 join engineering.progress_claim c on c.id = l.progress_claim_id
                where l.wbs_id = w.id and c.status = 'ACCEPTED'
                order by c.id desc limit 1), 0) < 100) as unfinished,
           (select coalesce(sum(contract_amount), 0) from w)
             <> (select contract_value from engineering.project where id = ${projectId}::uuid)
             as undivided,
           (select coalesce(sum(committed), 0) from engineering.cost_control
             where project_id = ${projectId}::uuid) as committed,
           (select coalesce(sum(debit - credit), 0) from finance.journal_line
             where wbs_id in (select id from w))
           - (select coalesce(-sum(contra_value), 0) from inventory.stock_ledger
               where wbs_id in (select id from w))
           - (select coalesce(sum(amount), 0) from procurement.service_receipt
               where wbs_id in (select id from w) and status = 'POSTED')
           - (select coalesce(sum(l.cost_amount), 0) from finance.vendor_invoice_line l
                join finance.vendor_invoice i on i.id = l.vendor_invoice_id
                join procurement.service_receipt s on s.id = l.service_receipt_id
               where s.wbs_id in (select id from w) and i.status = 'POSTED')
           - (select coalesce(sum(r.machine_cost + r.labour_cost + r.overhead_cost), 0)
                from engineering.work_order_report r
                join engineering.work_order_operation p on p.id = r.operation_id
                join engineering.work_order o on o.id = p.work_order_id
               where o.wbs_id in (select id from w) and r.status = 'POSTED')
           - (select coalesce(sum(amount), 0) from finance.cost_allocation
               where wbs_id in (select id from w)) as gap`;
  const { orders, budgets, claims, unfinished, additions, unbilled, undivided, committed, gap } =
    row!;
  return [
    ...(orders ? [`Work Order belum selesai: ${orders}.`] : []),
    ...(committed.isZero() ? [] : [`Masih ada pesanan terbuka ${rupiah(committed)}.`]),
    ...(budgets > 0 ? ['Masih ada revisi anggaran yang menunggu keputusan.'] : []),
    ...(claims ? [`Klaim progres belum selesai: ${claims}.`] : []),
    ...(additions ? [`Quotation tambahan belum dijawab customer: ${additions}.`] : []),
    ...(undivided ? ['Nilai kontraknya belum habis dibagi ke pekerjaan.'] : []),
    ...(unfinished ? [`Belum disetujui customer 100%: ${unfinished}.`] : []),
    ...(unbilled ? [`Belum ditagih ke customer: ${unbilled}.`] : []),
    ...(gap.isZero() ? [] : [`Biaya proyek berbeda ${rupiah(gap)} dari buku besar.`]),
  ];
}

const remainingOf = ({ eac, actual, committed }: ForecastRow): Amount =>
  Decimal.max(eac.minus(actual).minus(committed), 0);

const sumOf = <T>(rows: readonly T[], value: (row: T) => Amount): Amount =>
  rows.reduce((total, row) => total.plus(value(row)), ZERO);

const monthOf = (date: string) => `${date.slice(0, 7)}-01`;

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
