import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { randomUUIDv7 } from 'node:crypto';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal, sql } from '../../platform/db/sql.js';
import {
  documentNotFound,
  DocumentsService,
  today,
} from '../../platform/documents/documents.service.js';
import { completionOf, provisionOf } from '../engineering/project-completion.js';
import { COST_POOLS, type CostPool, type PostingPurpose } from '../finance/finance.dto.js';
import { JournalService } from '../finance/journal.service.js';
import { PostingRules } from '../finance/posting-rules.service.js';
import { SignedLines } from '../finance/signed-lines.js';
import { reference } from '../inventory/stock-select.js';
import type { MonthEndCostDto, MonthEndDto, MonthEndProjectDto } from './month-end.dto.js';

type Amount = InstanceType<typeof Decimal>;

interface Period {
  id: string;
  /** Tanggal 1 dan tanggal terakhir bulannya. */
  month: string;
  end: string;
  status: string;
}

interface CostRow {
  costType: CostPool;
  accounts: number;
  actual: Amount;
  absorbed: Amount;
  allocated: Amount;
}

interface ProjectRow {
  id: string;
  projectNo: string;
  name: string;
  price: Amount;
  actual: Amount;
  eac: Amount;
  estimatedAt: string | null;
  recognised: Amount;
  provided: Amount;
}

/** Yang menerima bagian biaya. Tanpa Job dan pekerjaan proyek berarti HPP. */
interface Target {
  jobId: string | null;
  wbsId: string | null;
  itemCategoryId: string | null;
  weight: Amount;
}

const ZERO = new Decimal(0);

const LABELS: Record<CostPool, string> = {
  MACHINE: 'biaya mesin',
  LABOUR: 'biaya tenaga kerja',
  OVERHEAD: 'overhead',
};
const ABSORBED: Record<CostPool, PostingPurpose> = {
  MACHINE: 'MACHINE_ABSORBED',
  LABOUR: 'LABOUR_ABSORBED',
  OVERHEAD: 'OVERHEAD_ABSORBED',
};

/**
 * Proses akhir bulan per BU: membagi biaya yang belum terserap tarif (K-10, K-15), lalu mengakui
 * pendapatan proyek dan cadangan ruginya (K-17). Yang dibukukan selalu selisih dari keadaan
 * seharusnya, jadi proses ini bisa diulang setelah ada transaksi susulan.
 */
@Injectable()
export class MonthEnd {
  constructor(
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(PostingRules) private readonly rules: PostingRules,
  ) {}

  async detail(tx: Tx, ctx: ActorContext, periodId: string): Promise<MonthEndDto> {
    const period = await periodOf(tx, periodId);
    const runnable = await isRunnable(tx, period);
    const units = await tx.businessUnit.findMany({
      where: { id: readableBusinessUnits(ctx) },
      ...reference,
      orderBy: { code: 'asc' },
    });
    const runs = await tx.monthEndRun.findMany({
      where: { fiscalPeriodId: periodId, businessUnitId: readableBusinessUnits(ctx) },
      include: {
        creator: { select: { displayName: true } },
        journal: { select: { id: true, journalNo: true } },
        projectRevenues: { include: { journal: { select: { id: true, journalNo: true } } } },
      },
      orderBy: { id: 'desc' },
    });
    const result: MonthEndDto = { id: period.id, month: period.month, units: [] };
    for (const businessUnit of units) {
      const costs = await costsOf(tx, period, businessUnit.id);
      const projects = await projectsOf(tx, period, businessUnit.id);
      const pending =
        costs.some((row) => !remainingOf(row).isZero()) ||
        projects.some((row) => hasChange(changeOf(row)));
      result.units.push({
        businessUnit,
        costs: costs.map(toCost),
        projects: projects.map(toProject),
        runs: runs
          .filter(({ businessUnitId }) => businessUnitId === businessUnit.id)
          .map((run) => ({
            id: run.id,
            createdBy: run.creator.displayName,
            createdAt: run.createdAt,
            journals: [run.journal, ...run.projectRevenues.map(({ journal }) => journal)].flatMap(
              (journal) => (journal ? [{ id: journal.id, docNo: journal.journalNo }] : []),
            ),
          })),
        canRun:
          pending &&
          runnable &&
          ctx.buIds.includes(businessUnit.id) &&
          permissionsOf(ctx.roles).includes('month-end.run'),
      });
    }
    return result;
  }

  /** Yang masih harus dikerjakan di BU ini, atau null bila sudah beres. */
  async pendingOf(tx: Tx, periodId: string, businessUnitId: string): Promise<string | null> {
    const period = await periodOf(tx, periodId);
    const costs = await costsOf(tx, period, businessUnitId);
    const problem = costs.map(problemOf).find((text) => text !== null);
    if (problem) return problem;
    if (costs.some((row) => !remainingOf(row).isZero())) {
      return 'Masih ada biaya yang belum dibagi ke Job dan proyek';
    }
    const projects = await projectsOf(tx, period, businessUnitId);
    const waiting = projects.filter((row) => hasChange(changeOf(row)));
    if (waiting.length === 0) return null;
    return `Pendapatan belum dibukukan untuk ${waiting.map((row) => row.projectNo).join(', ')}`;
  }

  async run(tx: Tx, ctx: ActorContext, periodId: string, businessUnitId: string): Promise<void> {
    assertCanActIn(ctx, businessUnitId);
    // Dua proses bersamaan akan membukukan selisih yang sama dua kali.
    await tx.$executeRaw`
      select pg_advisory_xact_lock(hashtext(${`month-end/${periodId}/${businessUnitId}`}))`;
    const period = await periodOf(tx, periodId);
    if (!(await isRunnable(tx, period))) {
      throw new ConflictException({
        code: 'PERIOD_NOT_READY',
        message: 'Proses akhir bulan dijalankan setelah bulannya lewat dan sebelum ditutup',
      });
    }
    const { code } = await tx.businessUnit.findUniqueOrThrow({ where: { id: businessUnitId } });
    const { organizationId, userId } = ctx;
    const id = randomUUIDv7();
    const costs = await costsOf(tx, period, businessUnitId);
    const problem = costs.map(problemOf).find((text) => text !== null);
    if (problem) throw new ConflictException({ code: 'COST_POOL_INCOMPLETE', message: problem });

    const shares: (Target & { costType: CostPool; amount: Amount })[] = [];
    for (const row of costs) {
      const remaining = remainingOf(row);
      if (remaining.isZero()) continue;
      const targets = await targetsOf(tx, period, businessUnitId, row.costType);
      shares.push(...divide(remaining, targets).map((s) => ({ ...s, costType: row.costType })));
    }
    const lines = new SignedLines();
    for (const share of shares) {
      const { jobId, wbsId, itemCategoryId, costType, amount } = share;
      const purpose = jobId ? 'WIP' : wbsId ? 'PROJECT_COST' : 'COGS';
      const accountFor = (key: PostingPurpose) =>
        this.rules.accountFor(tx, { purpose: key, itemCategoryId, businessUnitId });
      lines.add(
        await accountFor(purpose),
        { businessUnitId, jobId, wbsId, ...(wbsId && { projectCostType: costType }) },
        amount,
      );
      lines.add(await accountFor(ABSORBED[costType]), { businessUnitId }, amount.negated());
    }
    const input = lines.toInput();
    const journal =
      input.length > 0 &&
      (await this.journals.post(tx, ctx, {
        journalDate: period.end,
        businessUnitId,
        description: `Pembagian biaya yang belum terserap ${code} ${period.month.slice(0, 7)}`,
        source: { type: 'COST_ALLOCATION', id },
        lines: input,
      }));
    await tx.monthEndRun.create({
      data: {
        id,
        organizationId,
        fiscalPeriodId: periodId,
        businessUnitId,
        journalId: journal ? journal.id : null,
        createdBy: userId,
      },
    });
    await tx.costAllocation.createMany({
      data: shares
        .filter(({ amount }) => !amount.isZero())
        .map(({ jobId, wbsId, costType, amount }) => ({
          organizationId,
          monthEndRunId: id,
          jobId,
          wbsId,
          costType,
          amount,
        })),
    });

    // Setelah alokasi, karena biaya proyeknya bisa bertambah.
    let recognised = 0;
    for (const row of await projectsOf(tx, period, businessUnitId)) {
      const change = changeOf(row);
      if (!hasChange(change)) continue;
      await this.recognise(tx, ctx, id, period, businessUnitId, row, change);
      recognised += 1;
    }
    if (shares.length === 0 && recognised === 0) {
      throw new ConflictException({
        code: 'NOTHING_TO_POST',
        message: 'Tidak ada yang perlu dibukukan untuk bulan ini',
      });
    }
    await this.documents.record(tx, ctx, 'fiscal_period', 'month-end-run', periodId, {
      businessUnit: code,
      projects: recognised,
    });
  }

  private async recognise(
    tx: Tx,
    ctx: ActorContext,
    monthEndRunId: string,
    period: Period,
    businessUnitId: string,
    row: ProjectRow,
    { revenue, provision }: Change,
  ): Promise<void> {
    const id = randomUUIDv7();
    const lines = new SignedLines();
    const add = async (purpose: PostingPurpose, amount: Amount) => {
      if (amount.isZero()) return;
      const accountId = await this.rules.accountFor(tx, { purpose, businessUnitId });
      lines.add(accountId, { businessUnitId }, amount);
    };
    await add('CONTRACT_BALANCE', revenue);
    await add('REVENUE', revenue.negated());
    await add('PROJECT_LOSS', provision);
    await add('LOSS_PROVISION', provision.negated());
    const journal = await this.journals.post(tx, ctx, {
      journalDate: period.end,
      businessUnitId,
      description: `Pendapatan proyek ${row.projectNo} ${period.month.slice(0, 7)}`,
      source: { type: 'PROJECT_REVENUE', id },
      lines: lines.toInput(),
    });
    await tx.projectRevenue.create({
      data: {
        id,
        organizationId: ctx.organizationId,
        monthEndRunId,
        projectId: row.id,
        contractPrice: row.price,
        actualCost: row.actual,
        eac: row.eac,
        revenue,
        provision,
        journalId: journal.id,
      },
    });
  }
}

interface Change {
  revenue: Amount;
  provision: Amount;
}

const hasChange = ({ revenue, provision }: Change) => !revenue.isZero() || !provision.isZero();

const remainingOf = ({ actual, absorbed, allocated }: CostRow): Amount =>
  actual.minus(absorbed).minus(allocated);

/** Tanpa biaya sebenarnya, selisihnya akan menghapus biaya jam yang sudah dibebankan. */
function problemOf({ costType, accounts, actual, absorbed }: CostRow): string | null {
  if (absorbed.isZero() || !actual.isZero()) return null;
  return accounts === 0
    ? `Belum ada akun untuk ${LABELS[costType]}. Tandai akun bebannya di master akun.`
    : `Belum ada ${LABELS[costType]} yang dicatat di bulan ini, padahal jamnya sudah dibebankan.`;
}

const revenueOf = ({ price, actual, eac }: ProjectRow): Amount =>
  price.times(completionOf(actual, eac)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

const changeOf = (row: ProjectRow): Change => ({
  revenue: revenueOf(row).minus(row.recognised),
  provision: provisionOf(row.price, row.actual, row.eac).minus(row.provided),
});

const toCost = (row: CostRow): MonthEndCostDto => ({
  costType: row.costType,
  actual: row.actual.toFixed(2),
  absorbed: row.absorbed.toFixed(2),
  allocated: row.allocated.toFixed(2),
  remaining: remainingOf(row).toFixed(2),
  problem: problemOf(row),
});

function toProject(row: ProjectRow): MonthEndProjectDto {
  const change = changeOf(row);
  return {
    project: { id: row.id, docNo: row.projectNo },
    name: row.name,
    contractPrice: row.price.toFixed(2),
    actual: row.actual.toFixed(2),
    eac: row.eac.toFixed(2),
    estimatedAt: row.estimatedAt,
    completion: completionOf(row.actual, row.eac).times(100).toFixed(2),
    revenue: revenueOf(row).toFixed(2),
    revenueChange: change.revenue.toFixed(2),
    provision: provisionOf(row.price, row.actual, row.eac).toFixed(2),
    provisionChange: change.provision.toFixed(2),
  };
}

/** Dibagi menurut bobotnya. Pembulatannya kumulatif, jadi jumlahnya selalu persis. */
function divide(value: Amount, targets: Target[]): (Target & { amount: Amount })[] {
  const total = targets.reduce((sum, { weight }) => sum.plus(weight), ZERO);
  let weight = ZERO;
  let given = ZERO;
  return targets.map((target) => {
    weight = weight.plus(target.weight);
    const upTo = value.times(weight).dividedBy(total).toDecimalPlaces(2);
    const amount = upTo.minus(given);
    given = upTo;
    return { ...target, amount };
  });
}

async function periodOf(tx: Tx, id: string): Promise<Period> {
  const [period] = await tx.$queryRaw<Period[]>`
    select id, month::text as month, (month + interval '1 month - 1 day')::date::text as end, status
      from finance.fiscal_period where id = ${id}::uuid`;
  if (!period) throw documentNotFound();
  return period;
}

const isRunnable = async (tx: Tx, { status, end }: Period): Promise<boolean> =>
  status === 'OPEN' && end < (await today(tx));

/**
 * Biaya sebenarnya dibaca dari akun yang ditandai. Yang terserap dibaca dari laporan jam di balik
 * jurnalnya, karena ketiga jenisnya bisa memakai satu akun serapan.
 */
async function costsOf(tx: Tx, period: Period, businessUnitId: string): Promise<CostRow[]> {
  const rows = await tx.$queryRaw<CostRow[]>`
    with absorbed as (${hoursOf(period, businessUnitId)})
    select k.cost_type as "costType",
           (select count(*)::int from finance.account a where a.cost_pool = k.cost_type) as accounts,
           (select coalesce(sum(l.debit - l.credit), 0)
              from finance.ledger_line l
              join finance.account a on a.id = l.account_id
             where a.cost_pool = k.cost_type and l.business_unit_id = ${businessUnitId}::uuid
               and l.fiscal_period_id = ${period.id}::uuid and not l.year_closing) as actual,
           (select coalesce(sum(amount), 0) from absorbed b where b.cost_type = k.cost_type)
             as absorbed,
           (select coalesce(sum(c.amount), 0)
              from finance.cost_allocation c
              join finance.month_end_run r on r.id = c.month_end_run_id
             where c.cost_type = k.cost_type and r.business_unit_id = ${businessUnitId}::uuid
               and r.fiscal_period_id = ${period.id}::uuid) as allocated
      from unnest(${[...COST_POOLS]}::text[]) with ordinality as k (cost_type, seq)
     order by k.seq`;
  return rows;
}

/** Biaya jam yang dibukukan di bulan itu per Job atau pekerjaan proyek, termasuk pembatalannya. */
const hoursOf = (period: Period, businessUnitId: string) => sql`
  select k.cost_type, h.job_id, h.wbs_id,
         case when j.reversed_journal_id is null then k.amount else -k.amount end as amount
    from finance.journal j
    left join finance.journal o on o.id = j.reversed_journal_id
    join (select 'PRODUCTION_REPORT' as source_type, id, job_id, null::uuid as wbs_id,
                 machine_cost, labour_cost, overhead_cost
            from production.production_report
          union all
          select 'WORK_ORDER_REPORT', r.id, null, w.wbs_id,
                 r.machine_cost, r.labour_cost, r.overhead_cost
            from engineering.work_order_report r
            join engineering.work_order_operation p on p.id = r.operation_id
            join engineering.work_order w on w.id = p.work_order_id) h
      on h.source_type = coalesce(o.source_type, j.source_type)
     and h.id = coalesce(o.source_id, j.source_id)
   cross join lateral (values ('MACHINE', h.machine_cost), ('LABOUR', h.labour_cost),
                              ('OVERHEAD', h.overhead_cost)) k (cost_type, amount)
   where j.fiscal_period_id = ${period.id}::uuid
     and j.business_unit_id = ${businessUnitId}::uuid and k.amount <> 0`;

/**
 * Bobotnya biaya jam sejenis di bulan itu. Selama jam belum dicatat (K-10), dipakai nilai material
 * yang keluar. Bagian Job dan proyek yang sudah ditutup masuk HPP, begitu juga seluruhnya bila
 * bulan itu tidak ada kegiatan.
 */
async function targetsOf(
  tx: Tx,
  period: Period,
  businessUnitId: string,
  costType: CostPool,
): Promise<Target[]> {
  const rows = await tx.$queryRaw<(Target & { basis: number })[]>`
    with weights as (
      select 1 as basis, job_id, wbs_id, amount from (${hoursOf(period, businessUnitId)}) h
       where cost_type = ${costType}
      union all
      select 2, t.job_id, t.wbs_id, -t.contra_value
        from inventory.stock_ledger t
        left join inventory.stock_ledger o on o.id = t.reversed_ledger_id
       where coalesce(o.txn_type, t.txn_type) = 'ISSUE'
         and t.txn_date between ${period.month}::date and ${period.end}::date
         and num_nonnulls(t.job_id, t.wbs_id) = 1
    )
    select w.basis, sum(w.amount) as weight,
           case when j.status not in ('CLOSED', 'CANCELLED') then w.job_id end as "jobId",
           case when p.status = 'ACTIVE' then w.wbs_id end as "wbsId",
           i.item_category_id as "itemCategoryId"
      from weights w
      left join production.job j on j.id = w.job_id
      left join mdm.item i on i.id = j.item_id
      left join engineering.wbs b on b.id = w.wbs_id
      left join engineering.project p on p.id = b.project_id
     where coalesce(j.business_unit_id, p.business_unit_id) = ${businessUnitId}::uuid
     group by w.basis, w.job_id, w.wbs_id, j.status, p.status, i.item_category_id
    having sum(w.amount) > 0
     order by w.basis, w.job_id, w.wbs_id`;
  const first = rows[0]?.basis;
  return first === undefined
    ? [{ jobId: null, wbsId: null, itemCategoryId: null, weight: new Decimal(1) }]
    : rows.filter(({ basis }) => basis === first);
}

/**
 * Biaya aktualnya sampai akhir bulan itu, dibandingkan dengan perkiraan biaya akhir yang terbaru.
 * Yang sudah dibukukan hanya dihitung sampai bulan itu, supaya bulan sebelumnya bisa menyusul.
 */
async function projectsOf(tx: Tx, period: Period, businessUnitId: string): Promise<ProjectRow[]> {
  return tx.$queryRaw<ProjectRow[]>`
    select p.id, p.project_no as "projectNo", p.name,
           p.contract_value - (
             select coalesce(sum(a.amount), 0) from engineering.contract_addition a
              where a.project_id = p.id and a.accepted_on > ${period.end}::date) - (
             select coalesce(sum(n.net_amount), 0)
               from finance.credit_note n
               join finance.customer_invoice i on i.id = n.customer_invoice_id
              where i.project_id = p.id and n.status = 'POSTED'
                and n.credit_date <= ${period.end}::date) as price,
           (select coalesce(sum(l.debit - l.credit), 0)
              from finance.journal_line l
              join finance.journal j on j.id = l.journal_id
              join engineering.wbs w on w.id = l.wbs_id
             where w.project_id = p.id and j.journal_date <= ${period.end}::date) as actual,
           (select coalesce(sum(eac), 0) from engineering.wbs_forecast f
             where f.project_id = p.id) as eac,
           (select max(period)::text from engineering.project_estimate e
             where e.project_id = p.id) as "estimatedAt",
           coalesce(r.revenue, 0) as recognised, coalesce(r.provision, 0) as provided
      from engineering.project p
      left join lateral (
        select sum(x.revenue) as revenue, sum(x.provision) as provision
          from finance.project_revenue x
          join finance.month_end_run m on m.id = x.month_end_run_id
          join finance.fiscal_period f on f.id = m.fiscal_period_id
         where x.project_id = p.id and f.month <= ${period.month}::date) r on true
     where p.business_unit_id = ${businessUnitId}::uuid and p.status in ('ACTIVE', 'CLOSED')
     order by p.project_no`;
}
