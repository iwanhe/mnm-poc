import { ConflictException, Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { randomUUIDv7 } from 'node:crypto';
import { ApprovalService } from '../../platform/approval/approval.service.js';
import { permissionsOf, readsAllBusinessUnits } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import { documentNotFound, DocumentsService } from '../../platform/documents/documents.service.js';
import { rupiah } from '../../platform/money/amounts.js';
import type { FiscalPeriodDto } from '../finance/finance.dto.js';
import { lockCalendar, periodsOf } from '../finance/fiscal-periods.controller.js';
import { JournalService } from '../finance/journal.service.js';
import { PostingRules, PURPOSE_LABELS } from '../finance/posting-rules.service.js';
import { SignedLines } from '../finance/signed-lines.js';
import type { ReferenceDto } from '../master-data/organization.dto.js';
import { MonthEnd } from './month-end.service.js';
import type { ClosingCheckDto, ClosingCommand, PeriodClosingDto } from './period-closing.dto.js';
import { reconcile } from './subledgers.js';

type Amount = InstanceType<typeof Decimal>;
type Units = Map<string, ReferenceDto>;

const DOC_TYPE = 'FP';

/**
 * Tutup buku bulanan (REQ-24.2). Buku pembantu dibandingkan dengan buku besar pada saat ini:
 * keduanya hanya berubah bersama, jadi yang cocok sekarang juga cocok di akhir bulannya.
 */
@Injectable()
export class PeriodClosing implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(MonthEnd) private readonly monthEnd: MonthEnd,
    @Inject(PostingRules) private readonly rules: PostingRules,
  ) {}

  onModuleInit(): void {
    this.approvals.register(DOC_TYPE, {
      onApproved: (tx, ctx, { docId }) => this.reopen(tx, ctx, docId),
      onRejected: () => Promise.resolve(),
      onWithdrawn: () => Promise.resolve(),
    });
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<PeriodClosingDto> {
    const period = await find(tx, id);
    const units = await unitsOf(tx);
    const checks = period.status === 'OPEN' ? await this.checksOf(tx, period, units) : [];
    const visible = checks.filter(
      ({ businessUnit }) =>
        !businessUnit || readsAllBusinessUnits(ctx.roles) || ctx.buIds.includes(businessUnit.id),
    );
    const pending = await isPending(tx, id);
    const row = await tx.fiscalPeriod.findUniqueOrThrow({ where: { id } });
    const decidableStepId = await this.approvals.decidableStepOf(tx, ctx, id);
    return {
      id,
      month: period.month,
      status: period.status,
      checks: visible,
      hiddenProblems: checks.filter((check) => check.problem && !visible.includes(check)).length,
      reopenReason: pending ? row.reopenReason : null,
      commands: decidableStepId ? [] : commandsFor(ctx, period, checks, pending),
      decidableStepId,
      approvals: await this.approvals.history(tx, DOC_TYPE, id),
    };
  }

  async close(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    await lockCalendar(tx);
    // Menunggu transaksi yang sedang menulis jurnal di periode ini, dan menahan yang berikutnya.
    await this.documents.lock(tx, 'fiscal_period', id);
    const period = await find(tx, id);
    if (!period.canClose) {
      throw new ConflictException({
        code: 'PERIOD_NOT_CLOSABLE',
        message: 'Periode ditutup berurutan, setelah bulannya lewat',
      });
    }
    const units = await unitsOf(tx);
    const problems = (await this.checksOf(tx, period, units)).filter(({ problem }) => problem);
    if (problems.length > 0) {
      throw new ConflictException({
        code: 'PERIOD_NOT_READY',
        message: `Masih ada ${problems.length} hal di checklist yang belum beres`,
      });
    }
    if (isDecember(period)) await this.closeYear(tx, ctx, period, units);
    await this.setStatus(tx, ctx, period, 'CLOSED');
  }

  async requestReopen(tx: Tx, ctx: ActorContext, id: string, reason: string): Promise<void> {
    await lockCalendar(tx);
    const period = await find(tx, id);
    assertReopenable(period);
    await this.approvals.submit(tx, ctx, {
      docType: DOC_TYPE,
      docId: id,
      docNo: period.month.slice(0, 7),
      title: `Buka kembali periode ${period.month.slice(0, 7)}: ${reason}`.slice(0, 200),
      businessUnitId: null,
      steps: [{ role: 'DIRECTOR' }],
    });
    await tx.fiscalPeriod.update({
      where: { id },
      data: { reopenReason: reason, version: { increment: 1 } },
    });
  }

  withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, DOC_TYPE, id);
  }

  private async reopen(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    await lockCalendar(tx);
    const period = await find(tx, id);
    // Bulan berikutnya bisa saja ditutup selama menunggu keputusan.
    assertReopenable(period);
    const { reopenReason } = await tx.fiscalPeriod.findUniqueOrThrow({ where: { id } });
    await this.setStatus(tx, ctx, period, 'OPEN', reopenReason);
    const closings = await tx.journal.findMany({
      where: { fiscalPeriodId: id, sourceType: YEAR_CLOSING, reversal: null },
      orderBy: { id: 'asc' },
    });
    for (const { id: journalId, journalNo, journalDate } of closings) {
      await this.journals.reverse(tx, ctx, journalId, {
        journalDate: journalDate.toISOString().slice(0, 10),
        description: `Periode dibuka kembali, membalik ${journalNo}`,
      });
    }
  }

  /** Memindahkan sisa laba rugi setahun ke saldo laba, satu jurnal per BU (REQ-24.3). */
  private async closeYear(
    tx: Tx,
    ctx: ActorContext,
    { month }: FiscalPeriodDto,
    units: Units,
  ): Promise<void> {
    const year = month.slice(0, 4);
    const rows = await tx.$queryRaw<{ unit: string; accountId: string; amount: Amount }[]>`
      select l.business_unit_id as unit, l.account_id as "accountId", sum(l.amount) as amount
        from finance.ledger_line l join finance.account a on a.id = l.account_id
       where a.type in ('REVENUE', 'EXPENSE')
         and l.journal_date between make_date(${Number(year)}::int, 1, 1)
                                and make_date(${Number(year)}::int, 12, 31)
       group by l.business_unit_id, l.account_id, a.code having sum(l.amount) <> 0
       order by a.code`;
    for (const { id: businessUnitId, code } of units.values()) {
      const own = rows.filter(({ unit }) => unit === businessUnitId);
      if (own.length === 0) continue;
      const lines = new SignedLines();
      const retained = await this.rules.accountFor(tx, {
        purpose: 'RETAINED_EARNINGS',
        businessUnitId,
      });
      for (const { accountId, amount } of own) {
        lines.add(accountId, { businessUnitId }, amount.negated());
        lines.add(retained, { businessUnitId }, amount);
      }
      await this.journals.post(tx, ctx, {
        journalDate: `${year}-12-31`,
        businessUnitId,
        description: `Penutup tahun ${year} ${code}`,
        source: { type: YEAR_CLOSING, id: randomUUIDv7() },
        lines: lines.toInput(),
      });
    }
  }

  private async setStatus(
    tx: Tx,
    ctx: ActorContext,
    { id, month }: FiscalPeriodDto,
    status: 'OPEN' | 'CLOSED',
    reason?: string | null,
  ): Promise<void> {
    await tx.fiscalPeriod.update({ where: { id }, data: { status, version: { increment: 1 } } });
    await this.documents.record(
      tx,
      ctx,
      'fiscal_period',
      status === 'OPEN' ? 'reopened' : 'closed',
      id,
      { month, ...(reason && { reason }) },
    );
  }

  private async checksOf(
    tx: Tx,
    period: FiscalPeriodDto,
    units: Units,
  ): Promise<ClosingCheckDto[]> {
    const check = (
      name: string,
      unit: string | null,
      problem: string | null,
      amounts?: { subledger: Amount; ledger: Amount },
    ): ClosingCheckDto => ({
      name,
      businessUnit: unit ? units.get(unit)! : null,
      subledger: amounts?.subledger.toFixed(2) ?? null,
      ledger: amounts?.ledger.toFixed(2) ?? null,
      problem,
    });
    const stock = await tx.$queryRaw<
      { unit: string; subledger: Amount; ledger: Amount; difference: Amount; wrong: number }[]
    >`
      select business_unit_id as unit, ledger_value as subledger, gl_value as ledger, difference,
             qty_mismatches as wrong
        from reporting.stock_gl_reconciliation order by business_unit`;
    const books = (await reconcile(tx)).map((row) =>
      check(
        capitalize(row.purposes.map((purpose) => PURPOSE_LABELS[purpose]).join(' dan ')),
        row.businessUnitId,
        differenceOf(row.subledger.minus(row.ledger)),
        row,
      ),
    );
    const pending: ClosingCheckDto[] = [];
    for (const unit of units.keys()) {
      const problem = await this.monthEnd.pendingOf(tx, period.id, unit);
      pending.push(check('Proses akhir bulan', unit, problem));
    }
    return [
      ...stock.map(({ unit, wrong, difference, ...amounts }) =>
        check(
          'Persediaan',
          unit,
          differenceOf(difference) ??
            (wrong > 0 ? `Qty ${wrong} saldo stok berbeda dari kartunya` : null),
          amounts,
        ),
      ),
      ...books,
      ...pending,
      ...(await waitingOf(tx, period.month)).map(({ unit, numbers }) =>
        check('Dokumen menunggu approval', unit, `Putuskan atau tarik dulu ${numbers}`),
      ),
      ...(await banksOf(tx, period)).map(({ code, problem }) =>
        check(`Rekening ${code}`, null, problem),
      ),
    ];
  }
}

const YEAR_CLOSING = 'YEAR_CLOSING';

const isDecember = ({ month }: FiscalPeriodDto) => month.slice(5, 7) === '12';

const capitalize = (text: string) => text[0]!.toUpperCase() + text.slice(1);

const differenceOf = (amount: Amount): string | null =>
  amount.isZero() ? null : `Berbeda ${rupiah(amount.abs())}`;

const isPending = async (tx: Tx, docId: string): Promise<boolean> =>
  (await tx.approvalInstance.count({ where: { docType: DOC_TYPE, docId, status: 'PENDING' } })) > 0;

async function unitsOf(tx: Tx): Promise<Units> {
  const rows = await tx.businessUnit.findMany({
    select: { id: true, code: true, name: true },
    orderBy: { code: 'asc' },
  });
  return new Map(rows.map((row) => [row.id, row]));
}

async function find(tx: Tx, id: string): Promise<FiscalPeriodDto> {
  const period = (await periodsOf(tx)).find((row) => row.id === id);
  if (!period) throw documentNotFound();
  return period;
}

function assertReopenable({ canReopen }: FiscalPeriodDto): void {
  if (canReopen) return;
  throw new ConflictException({
    code: 'PERIOD_NOT_REOPENABLE',
    message: 'Hanya periode yang terakhir ditutup yang bisa dibuka lagi',
  });
}

function commandsFor(
  ctx: ActorContext,
  { canClose, canReopen }: FiscalPeriodDto,
  checks: ClosingCheckDto[],
  pending: boolean,
): ClosingCommand[] {
  if (!permissionsOf(ctx.roles).includes('finance-setup.manage')) return [];
  if (pending) return ['withdraw'];
  if (canClose && checks.every(({ problem }) => !problem)) return ['close'];
  return canReopen ? ['reopen'] : [];
}

/** Setelah periodenya ditutup, dokumen ini tidak bisa dibukukan lagi dengan tanggalnya. */
const waitingOf = (tx: Tx, month: string) =>
  tx.$queryRaw<{ unit: string; numbers: string }[]>`
    select business_unit_id as unit, string_agg(doc_no, ', ' order by doc_no) as numbers
      from (select business_unit_id, document_no as doc_no, journal_date as day
              from finance.manual_journal where status = 'SUBMITTED'
            union all
            select business_unit_id, invoice_no, posting_date
              from finance.vendor_invoice where status = 'SUBMITTED'
            union all
            select i.business_unit_id, n.note_no, n.credit_date
              from finance.credit_note n
              join finance.customer_invoice i on i.id = n.customer_invoice_id
             where n.status = 'SUBMITTED') d
     where day < ${month}::date + interval '1 month'
     group by business_unit_id order by business_unit_id`;

/**
 * Mutasi bank sampai akhir bulan harus sudah dicocokkan semuanya. Jurnal yang belum muncul di
 * bank boleh tersisa, misalnya transfer di hari terakhir. Kas tidak punya mutasi bank.
 */
async function banksOf(
  tx: Tx,
  { month }: FiscalPeriodDto,
): Promise<{ code: string; problem: string | null }[]> {
  const rows = await tx.$queryRaw<
    { code: string; unmatched: number; imported: boolean; used: boolean }[]
  >`
    select b.code,
           (select count(*)::int from finance.bank_statement_line l
             where l.bank_account_id = b.id and l.txn_date < d.next
               and not exists (select from finance.bank_match_item m
                                where m.bank_statement_line_id = l.id)) as unmatched,
           exists (select from finance.bank_statement_line l
                    where l.bank_account_id = b.id and l.txn_date >= ${month}::date
                      and l.txn_date < d.next) as imported,
           exists (select from finance.ledger_line l
                    where l.account_id = b.account_id and l.journal_date >= ${month}::date
                      and l.journal_date < d.next) as used
      from finance.bank_account b
     cross join (select ${month}::date + interval '1 month' as next) d
     where b.bank_name is not null
     order by b.code`;
  return rows
    .filter(({ unmatched, imported, used }) => unmatched > 0 || imported || used)
    .map(({ code, unmatched, imported }) => ({
      code,
      problem:
        unmatched > 0
          ? `${unmatched} mutasi bank belum dicocokkan`
          : imported
            ? null
            : 'Mutasi bank bulan ini belum diimpor',
    }));
}
