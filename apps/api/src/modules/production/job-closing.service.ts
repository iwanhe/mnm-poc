import { ConflictException, Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { ApprovalService } from '../../platform/approval/approval.service.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import {
  documentNotFound,
  DocumentsService,
  today,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { type JournalLineInput, JournalService } from '../finance/journal.service.js';
import { PostingRules } from '../finance/posting-rules.service.js';
import { StockPostingService } from '../inventory/stock-posting.service.js';
import { UNVALUED_LOCATIONS } from '../inventory/stock.types.js';
import { COST_TYPES } from './cost-types.js';
import type { JobCostCommand, JobCostDto } from './job-cost.dto.js';
import { JobCosting } from './job-costing.service.js';

type Amount = InstanceType<typeof Decimal>;

const ZERO = new Decimal(0);

const job = {
  id: true,
  jobNo: true,
  status: true,
  version: true,
  businessUnitId: true,
  parentJobId: true,
  itemId: true,
  item: { select: { name: true, lotControl: true, itemCategoryId: true } },
  closings: {
    where: { status: 'POSTED' },
    include: { creator: { select: { displayName: true } } },
  },
  children: { select: { jobNo: true, status: true } },
} as const satisfies Prisma.JobSelect;

type Job = Prisma.JobGetPayload<{ select: typeof job }>;

/** Hasil Job yang masih di stok, dan yang sudah dipakai Job lain. */
interface Whereabouts {
  balances: { id: string; qty: Amount }[];
  consumers: { id: string; businessUnitId: string; qty: Amount }[];
}

/**
 * Biaya aktual dan penutupan Job. Hasil Job masuk stok dengan biaya estimasi (K-14), jadi saldo
 * WIP-nya saat ditutup adalah selisih aktual dan estimasi. Selisih itu mengikuti barangnya.
 */
@Injectable()
export class JobClosing implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(JobCosting) private readonly costing: JobCosting,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(PostingRules) private readonly rules: PostingRules,
    @Inject(StockPostingService) private readonly stock: StockPostingService,
  ) {}

  onModuleInit(): void {
    this.approvals.register('RO', {
      onApproved: (tx, ctx, { docId }) => this.reopen(tx, ctx, docId),
      onRejected: () => Promise.resolve(),
      onWithdrawn: () => Promise.resolve(),
    });
  }

  async cost(tx: Tx, ctx: ActorContext, id: string): Promise<JobCostDto> {
    const row = await tx.job.findFirst({
      where: { id, businessUnitId: readableBusinessUnits(ctx) },
      select: job,
    });
    if (!row) throw documentNotFound();
    const actual = await actualCost(tx, id);
    const estimate = await this.costing.estimateOf(tx, id);
    const standard = await standardOf(tx, id);
    const [closing] = row.closings;
    const wip = sumOf(await wipOf(tx, id), ({ balance }) => balance);
    const total = sumOf([...actual.values()], (amount) => amount);
    return {
      version: row.version,
      lines: COST_TYPES.map((costType) => ({
        costType,
        standard: standard && (standard.get(costType) ?? ZERO).toFixed(2),
        estimate: (estimate.get(costType) ?? ZERO).toFixed(2),
        actual: (actual.get(costType) ?? ZERO).toFixed(2),
      })),
      standard: standard && sumOf([...standard.values()], (amount) => amount).toFixed(2),
      estimate: sumOf([...estimate.values()], (amount) => amount.toDecimalPlaces(2)).toFixed(2),
      actual: total.toFixed(2),
      received: total
        .minus(wip)
        .minus(closing?.variance ?? 0)
        .toFixed(2),
      wip: wip.toFixed(2),
      closing: closing
        ? {
            closingDate: closing.closingDate.toISOString().slice(0, 10),
            closedBy: closing.creator.displayName,
            variance: closing.variance.toFixed(2),
            stockAmount: closing.stockAmount.toFixed(2),
            otherJobAmount: closing.otherJobAmount.toFixed(2),
            cogsAmount: closing.cogsAmount.toFixed(2),
            reopenReason: (await isPending(tx, id)) ? closing.reopenReason : null,
          }
        : null,
      commands: await this.commandsFor(tx, ctx, row),
    };
  }

  async close(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (row.status !== 'COMPLETED') throw wrongStatus('Hanya Job selesai yang bisa ditutup');
    const open = row.children.find(({ status }) => !['CLOSED', 'CANCELLED'].includes(status));
    if (open) throw wrongStatus(`Tutup dulu Job turunan ${open.jobNo}`);
    const { made, waiting } = await outputOf(tx, id);
    if (waiting.greaterThan(0)) {
      throw wrongStatus(`Masih ada ${waiting.toFixed()} hasil baik yang belum diterima gudang`);
    }

    const closingDate = await today(tx);
    const variance = sumOf(await wipOf(tx, id), ({ balance }) => balance);
    const where = await whereaboutsOf(tx, row);
    const share = sharer(variance, made);
    // Pemakaian Job lain pasti berasal dari Job ini, sedangkan stok tanpa lot bisa dari mana saja.
    const others = where.consumers.map((consumer) => ({ ...consumer, value: share(consumer.qty) }));
    const stock = where.balances.map(({ id: balanceId, qty }) => ({
      balanceId,
      value: share(qty),
    }));
    const stockAmount = sumOf(stock, ({ value }) => value);
    const otherJobAmount = sumOf(others, ({ value }) => value);
    const cogsAmount = variance.minus(stockAmount).minus(otherJobAmount);
    const closing = await tx.jobClosing.create({
      data: {
        organizationId: ctx.organizationId,
        jobId: id,
        closingDate: new Date(closingDate),
        variance,
        stockAmount,
        otherJobAmount,
        cogsAmount,
        createdBy: ctx.userId,
      },
    });
    const entries = stock.filter(({ value }) => !value.isZero());
    if (entries.length > 0) {
      await this.stock.revalue(tx, ctx, {
        txnDate: closingDate,
        source: { type: SOURCE, id: closing.id, no: `Job ${row.jobNo}` },
        jobId: id,
        entries,
      });
    }
    const journalId = await this.clear(tx, ctx, row, closing.id, closingDate, others, cogsAmount);
    if (journalId) {
      await tx.jobClosing.update({ where: { id: closing.id }, data: { journalId } });
    }
    await tx.job.update({
      where: { id },
      data: { status: 'CLOSED', version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'job', 'closed', id, { variance: variance.toFixed(2) });
  }

  async requestReopen(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    version: number,
    reason: string,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    const closing = await reopenable(tx, row);
    await this.approvals.submit(tx, ctx, {
      docType: 'RO',
      docId: id,
      docNo: row.jobNo,
      title: `Buka kembali Job ${row.item.name}: ${reason}`.slice(0, 200),
      businessUnitId: row.businessUnitId,
      steps: [{ role: 'DIRECTOR' }],
    });
    await tx.jobClosing.update({ where: { id: closing.id }, data: { reopenReason: reason } });
    await tx.job.update({ where: { id }, data: { version: { increment: 1 } } });
  }

  withdrawReopen(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'RO', id);
  }

  /** Membalik penutupannya. Job kembali selesai, dan biayanya bisa dilengkapi. */
  private async reopen(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    await this.documents.lock(tx, 'job', id);
    const row = await tx.job.findUniqueOrThrow({ where: { id }, select: job });
    const closing = await reopenable(tx, row);
    await tx.job.update({
      where: { id },
      data: { status: 'COMPLETED', version: { increment: 1 } },
    });
    const txnDate = await today(tx);
    const posted = await tx.stockLedger.findMany({
      where: { sourceType: SOURCE, sourceId: closing.id, txnType: 'COST_ADJ' },
      orderBy: { id: 'asc' },
    });
    if (posted.length > 0) {
      const entries: { balanceId: string; value: Amount }[] = [];
      for (const { itemId, locationId, binId, lotId, contraValue } of posted) {
        const balance = await tx.stockBalance.findFirstOrThrow({
          where: { itemId, locationId, binId, lotId, ownerCustomerId: null },
          select: { id: true },
        });
        entries.push({ balanceId: balance.id, value: contraValue.negated() });
      }
      await this.stock.revalue(tx, ctx, {
        txnDate,
        source: { type: SOURCE, id: closing.id, no: `Job ${row.jobNo}, dibuka kembali` },
        jobId: id,
        entries,
      });
    }
    if (closing.journalId) {
      await this.journals.reverse(tx, ctx, closing.journalId, {
        journalDate: txnDate,
        description: `Job ${row.jobNo} dibuka kembali`,
      });
    }
    await tx.jobClosing.update({
      where: { id: closing.id },
      data: { status: 'REOPENED', version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'job', 'reopened', id, { reason: closing.reopenReason });
  }

  /** Menghabiskan WIP Job ke Job pemakai dan HPP, setelah bagian stoknya dikoreksi. */
  private async clear(
    tx: Tx,
    ctx: ActorContext,
    row: Job,
    closingId: string,
    journalDate: string,
    others: (Whereabouts['consumers'][number] & { value: Amount })[],
    cogs: Amount,
  ): Promise<string | null> {
    const { id, businessUnitId, item } = row;
    const { itemCategoryId } = item;
    const lines: JournalLineInput[] = (await wipOf(tx, id)).map((wip) => ({
      accountId: wip.accountId,
      businessUnitId: wip.businessUnitId,
      jobId: id,
      ...sides(wip.balance.negated()),
    }));
    for (const { id: jobId, businessUnitId: unit, value } of others) {
      if (value.isZero()) continue;
      const accountId = await this.rules.accountFor(tx, {
        purpose: 'WIP',
        itemCategoryId,
        businessUnitId: unit,
      });
      lines.push({ accountId, businessUnitId: unit, jobId, ...sides(value) });
    }
    if (!cogs.isZero()) {
      const accountId = await this.rules.accountFor(tx, {
        purpose: 'COGS',
        itemCategoryId,
        businessUnitId,
      });
      lines.push({ accountId, businessUnitId, ...sides(cogs) });
    }
    if (lines.length === 0) return null;
    const journal = await this.journals.post(tx, ctx, {
      journalDate,
      businessUnitId,
      description: `Selisih biaya Job ${row.jobNo}`,
      source: { type: 'JOB_CLOSING', id: closingId },
      lines,
    });
    return journal.id;
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<Job> {
    await this.documents.lock(tx, 'job', id, version);
    const row = await tx.job.findUniqueOrThrow({ where: { id }, select: job });
    assertCanActIn(ctx, row.businessUnitId);
    return row;
  }

  private async commandsFor(tx: Tx, ctx: ActorContext, row: Job): Promise<JobCostCommand[]> {
    const closes =
      permissionsOf(ctx.roles).includes('job.close') && ctx.buIds.includes(row.businessUnitId);
    if (!closes) return [];
    if (row.status === 'COMPLETED') return ['close'];
    if (row.status !== 'CLOSED') return [];
    if (await isPending(tx, row.id)) return ['withdraw'];
    return (await sameMonth(tx, row)) ? ['reopen'] : [];
  }
}

/** Sumber koreksi nilai stok dari penutupan Job. */
const SOURCE = 'JC';

const isPending = async (tx: Tx, docId: string): Promise<boolean> =>
  (await tx.approvalInstance.count({ where: { docType: 'RO', docId, status: 'PENDING' } })) > 0;

const sameMonth = async (tx: Tx, { closings }: Job): Promise<boolean> =>
  closings[0]?.closingDate.toISOString().slice(0, 7) === (await today(tx)).slice(0, 7);

/** Penutupan yang masih boleh dibuka: di bulan yang sama (K-12). */
async function reopenable(tx: Tx, row: Job): Promise<Job['closings'][number]> {
  const [closing] = row.closings;
  if (row.status !== 'CLOSED' || !closing) throw wrongStatus('Job ini tidak sedang ditutup');
  if (!(await sameMonth(tx, row))) {
    throw new ConflictException({
      code: 'REOPEN_EXPIRED',
      message: 'Job hanya bisa dibuka kembali di bulan yang sama dengan penutupannya',
    });
  }
  return closing;
}

/** Hanya baris barang dalam proses yang menyebut Job, lihat `JournalLineInput.jobId`. */
const wipOf = (tx: Tx, jobId: string) =>
  tx.$queryRaw<{ accountId: string; businessUnitId: string; balance: Amount }[]>`
    select account_id as "accountId", business_unit_id as "businessUnitId",
           sum(debit - credit) as balance
      from finance.journal_line where job_id = ${jobId}::uuid
     group by 1, 2 having sum(debit - credit) <> 0 order by 1, 2`;

async function actualCost(tx: Tx, jobId: string): Promise<Map<string, Amount>> {
  const rows = await tx.$queryRaw<{ costType: string; amount: Amount }[]>`
    select cost_type as "costType", amount from reporting.job_cost where job_id = ${jobId}::uuid`;
  return new Map(rows.map(({ costType, amount }) => [costType, amount]));
}

/** Biaya standar untuk qty Job ini, menurut tahun dibuatnya. Null bila belum dihitung. */
async function standardOf(tx: Tx, jobId: string): Promise<Map<string, Amount> | null> {
  const rows = await tx.$queryRaw<{ costType: string | null; amount: Amount }[]>`
    select l.cost_type as "costType", round(l.unit_cost * j.qty, 2) as amount
      from production.job j
      join production.standard_cost s
        on s.item_id = j.item_id
       and s.year = extract(year from j.created_at at time zone 'Asia/Jakarta')
      left join production.standard_cost_line l on l.standard_cost_id = s.id
     where j.id = ${jobId}::uuid`;
  if (rows.length === 0) return null;
  return new Map(rows.flatMap(({ costType, amount }) => (costType ? [[costType, amount]] : [])));
}

/** Hasil yang sudah masuk stok, dan hasil baik yang belum diterima gudang. */
async function outputOf(tx: Tx, jobId: string): Promise<{ made: Amount; waiting: Amount }> {
  const [row] = await tx.$queryRaw<{ made: Amount; good: Amount }[]>`
    select (select coalesce(sum(t.qty), 0) from inventory.stock_ledger t
              left join inventory.stock_ledger o on o.id = t.reversed_ledger_id
             where t.job_id = ${jobId}::uuid
               and coalesce(o.txn_type, t.txn_type) = 'PROD_RECEIPT'
               and coalesce(o.source_type, t.source_type) = 'JO') as made,
           (select coalesce(sum(r.qty_good), 0) from production.production_report r
             where r.job_id = ${jobId}::uuid and r.status = 'POSTED'
               and r.operation_id = (select id from production.job_operation
                                      where job_id = ${jobId}::uuid
                                      order by seq_no desc limit 1)) as good`;
  return { made: row!.made, waiting: row!.good.minus(row!.made) };
}

/**
 * Item tanpa lot tidak bisa ditelusuri per Job: yang dihitung stoknya di BU itu dan pemakaian Job
 * induknya, paling banyak sejumlah hasil Job ini.
 */
async function whereaboutsOf(tx: Tx, row: Job): Promise<Whereabouts> {
  const { id, itemId, businessUnitId, parentJobId, item } = row;
  // Selama nilainya terkunci, stok item ini tidak bisa bergerak.
  await tx.$queryRaw`
    select id from inventory.item_valuation where item_id = ${itemId}::uuid order by id for update`;
  const lots = await tx.$queryRaw<{ id: string }[]>`
    with recursive own as (
      select distinct lot_id as id from inventory.stock_ledger
       where job_id = ${id}::uuid and txn_type = 'PROD_RECEIPT' and source_type = 'JO'
         and lot_id is not null
      union
      select l.id from inventory.item_lot l join own on own.id = l.source_lot_id
    )
    select id from own`;
  const lotIds = lots.map((lot) => lot.id);
  const balances = await tx.stockBalance.findMany({
    where: {
      itemId,
      ownerCustomerId: null,
      qtyOnHand: { gt: 0 },
      location: {
        type: { notIn: UNVALUED_LOCATIONS },
        ...(!item.lotControl && { warehouse: { businessUnitId } }),
      },
      ...(item.lotControl && { lotId: { in: lotIds } }),
    },
    select: { id: true, qtyOnHand: true },
    orderBy: { id: 'asc' },
  });
  const consumers = await tx.$queryRaw<Whereabouts['consumers']>`
    select j.id, j.business_unit_id as "businessUnitId", -sum(t.qty) as qty
      from inventory.stock_ledger t
      join production.job j on j.id = t.job_id
      left join inventory.stock_ledger o on o.id = t.reversed_ledger_id
     where t.item_id = ${itemId}::uuid and coalesce(o.txn_type, t.txn_type) = 'ISSUE'
       and t.owner_customer_id is null and j.id <> ${id}::uuid and j.status <> 'CLOSED'
       and case when ${item.lotControl} then t.lot_id = any(${lotIds}::uuid[])
                else j.id = ${parentJobId}::uuid end
     group by j.id, j.business_unit_id having sum(t.qty) < 0 order by j.id`;
  return {
    balances: balances.map((balance) => ({ id: balance.id, qty: balance.qtyOnHand })),
    consumers,
  };
}

/**
 * Bagian nilai untuk setiap qty berikutnya. Pembulatannya kumulatif, jadi bila semua hasil sudah
 * terbagi, jumlahnya tepat sama dengan nilainya.
 */
function sharer(value: Amount, total: Amount): (qty: Amount) => Amount {
  let done = ZERO;
  const upTo = (qty: Amount) =>
    total.greaterThan(0) ? value.times(qty).dividedBy(total).toDecimalPlaces(2) : ZERO;
  return (qty) => {
    const next = Decimal.min(done.plus(qty), total);
    const part = upTo(next).minus(upTo(done));
    done = next;
    return part;
  };
}

const sides = (amount: Amount) => ({
  debit: amount.isPositive() ? amount.toFixed(2) : '0',
  credit: amount.isNegative() ? amount.abs().toFixed(2) : '0',
});

const sumOf = <T>(rows: readonly T[], value: (row: T) => Amount): Amount =>
  rows.reduce((total, row) => total.plus(value(row)), ZERO);
