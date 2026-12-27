import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { readsAllBusinessUnits, permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import {
  documentNotFound,
  DocumentsService,
  today,
} from '../../platform/documents/documents.service.js';
import { rupiah } from '../../platform/money/amounts.js';
import { reference } from '../inventory/stock-select.js';
import type {
  BankEntryDto,
  BankMatchPageDto,
  ListBankMatchesQuery,
  MatchBankDto,
  ReconciliationDto,
  StatementLineDto,
} from './bank-reconciliation.dto.js';
import type { StatementRow } from './bank-statement-csv.js';

type Amount = InstanceType<typeof Decimal>;

const ZERO = new Decimal(0);
/** Beda hari yang masih wajar antara pencatatan dan mutasinya. */
const DAYS_APART = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

const entrySelect = {
  id: true,
  debit: true,
  credit: true,
  businessUnitId: true,
  businessUnit: reference,
  journal: {
    select: {
      id: true,
      journalNo: true,
      journalDate: true,
      description: true,
      reversedJournalId: true,
    },
  },
} as const satisfies Prisma.JournalLineSelect;

type Entry = Prisma.JournalLineGetPayload<{ select: typeof entrySelect }>;
type StatementLine = Prisma.BankStatementLineGetPayload<object>;

/**
 * Rekonsiliasi bank (REQ-23.5). Mutasi dari bank dicocokkan dengan jurnal di akun rekeningnya.
 * Yang dicocokkan jumlahnya harus sama, satu lawan satu atau berkelompok.
 */
@Injectable()
export class BankReconciliation {
  constructor(@Inject(DocumentsService) private readonly documents: DocumentsService) {}

  async overview(tx: Tx, ctx: ActorContext, id: string): Promise<ReconciliationDto> {
    const bank = await tx.bankAccount.findUnique({ where: { id } });
    if (!bank) throw documentNotFound();
    const lines = await openLines(tx, id);
    const entries = await openEntries(tx, bank.accountId);
    const last = await tx.bankStatementLine.findFirst({
      where: { bankAccountId: id, balance: { not: null } },
      orderBy: [{ txnDate: 'desc' }, { bankStatementImportId: 'desc' }, { lineNo: 'desc' }],
    });
    const [book] = await tx.$queryRaw<{ balance: Amount }[]>`
      select coalesce(sum(debit - credit), 0) as balance
        from finance.journal_line where account_id = ${bank.accountId}::uuid`;
    const imported = await tx.bankStatementImport.findFirst({
      where: { bankAccountId: id },
      include: { creator: { select: { displayName: true } } },
      orderBy: { id: 'desc' },
    });
    // Tanpa yang belum cocok, kedua saldo harus sama.
    const difference =
      last &&
      book!.balance
        .minus(sumOf(entries.map(amountOf)))
        .minus(last.balance!.minus(sumOf(lines.map(({ amount }) => amount))));
    return {
      bankAccount: { id, code: bank.code, name: bank.name },
      bookBalance: book!.balance.toFixed(2),
      bankBalance: last?.balance!.toFixed(2) ?? null,
      bankDate: last ? isoDate(last.txnDate) : null,
      difference: difference?.toFixed(2) ?? null,
      lastImport: imported && {
        fileName: imported.fileName,
        importedRows: imported.importedRows,
        skippedRows: imported.skippedRows,
        createdBy: imported.creator.displayName,
        createdAt: imported.createdAt,
      },
      statementLines: lines.slice(0, 500).map(toLine),
      entries: entries.slice(0, 500).map((entry) => toEntry(ctx, entry)),
      canManage: permissionsOf(ctx.roles).includes('bank.manage'),
    };
  }

  /** Baris yang sudah pernah diimpor dilewati, jadi berkas yang tumpang tindih aman. */
  async importStatement(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    fileName: string,
    rows: StatementRow[],
  ): Promise<void> {
    await this.documents.lock(tx, 'bank_account', id);
    const now = await today(tx);
    const future = rows.find(({ txnDate }) => txnDate > now);
    if (future) {
      throw invalid(
        'DATE_IN_FUTURE',
        `Ada mutasi bertanggal ${future.txnDate}, lebih dari hari ini`,
      );
    }
    const known = await tx.bankStatementLine.findMany({
      where: { bankAccountId: id, rowKey: { in: rows.map(({ rowKey }) => rowKey) } },
      select: { rowKey: true },
    });
    const keys = new Set(known.map(({ rowKey }) => rowKey));
    const fresh = rows.filter(({ rowKey }) => !keys.has(rowKey));
    const { organizationId } = ctx;
    const { id: importId } = await tx.bankStatementImport.create({
      data: {
        organizationId,
        bankAccountId: id,
        fileName: fileName.slice(0, 200),
        importedRows: fresh.length,
        skippedRows: rows.length - fresh.length,
        createdBy: ctx.userId,
      },
      select: { id: true },
    });
    await tx.bankStatementLine.createMany({
      data: fresh.map(({ txnDate, ...row }, index) => ({
        ...row,
        organizationId,
        bankAccountId: id,
        bankStatementImportId: importId,
        lineNo: index + 1,
        txnDate: new Date(txnDate),
      })),
    });
    await this.documents.record(tx, ctx, 'bank_account', 'statement_imported', id, {
      fileName,
      importedRows: fresh.length,
    });
  }

  async match(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { statementLineIds, journalLineIds }: MatchBankDto,
  ): Promise<void> {
    if (statementLineIds.length + journalLineIds.length < 2) {
      throw invalid('SELECTION_REQUIRED', 'Pilih mutasi bank dan jurnal yang dicocokkan');
    }
    const accountId = await this.lock(tx, id);
    const lines = (await openLines(tx, id)).filter((line) => statementLineIds.includes(line.id));
    const entries = (await openEntries(tx, accountId)).filter((entry) =>
      journalLineIds.includes(entry.id),
    );
    if (lines.length + entries.length < statementLineIds.length + journalLineIds.length) {
      throw new ConflictException({
        code: 'ALREADY_MATCHED',
        message: 'Ada yang sudah dicocokkan atau bukan dari rekening ini. Muat ulang halamannya.',
      });
    }
    const gap = sumOf(lines.map(({ amount }) => amount)).minus(sumOf(entries.map(amountOf)));
    if (!gap.isZero()) {
      throw invalid('AMOUNTS_DIFFER', `Jumlahnya berbeda ${rupiah(gap.abs())}`);
    }
    await this.save(tx, ctx, id, statementLineIds, journalLineIds, false);
  }

  /**
   * Hanya pasangan yang tidak meragukan: jumlahnya sama, tanggalnya berdekatan, dan tidak ada calon
   * lain. Jurnal yang dibalik dipasangkan dengan jurnal baliknya, karena uangnya tidak jadi bergerak.
   */
  async matchAutomatically(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    const accountId = await this.lock(tx, id);
    const all = await openEntries(tx, accountId);
    const reversed = new Set<string>();
    for (const entry of all) {
      const { reversedJournalId } = entry.journal;
      const original =
        reversedJournalId && all.find(({ journal }) => journal.id === reversedJournalId);
      if (!original || !amountOf(original).plus(amountOf(entry)).isZero()) continue;
      reversed.add(original.id).add(entry.id);
      await this.save(tx, ctx, id, [], [original.id, entry.id], true);
    }
    const entries = all.filter((entry) => !reversed.has(entry.id));
    const lines = await openLines(tx, id);
    const fits = (line: StatementLine, entry: Entry) =>
      line.amount.equals(amountOf(entry)) &&
      Math.abs(line.txnDate.getTime() - entry.journal.journalDate.getTime()) <= DAYS_APART * DAY_MS;
    for (const line of lines) {
      const candidates = entries.filter((entry) => fits(line, entry));
      const [entry] = candidates;
      if (!entry || candidates.length > 1) continue;
      if (lines.filter((other) => fits(other, entry)).length > 1) continue;
      await this.save(tx, ctx, id, [line.id], [entry.id], true);
    }
  }

  async matches(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { page, pageSize }: ListBankMatchesQuery,
  ): Promise<BankMatchPageDto> {
    const where = { bankAccountId: id };
    const rows = await tx.bankMatch.findMany({
      where,
      include: {
        creator: { select: { displayName: true } },
        items: { include: { bankStatementLine: true, journalLine: { select: entrySelect } } },
      },
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        automatic: row.automatic,
        createdBy: row.creator.displayName,
        createdAt: row.createdAt,
        statementLines: row.items.flatMap(({ bankStatementLine }) =>
          bankStatementLine ? [toLine(bankStatementLine)] : [],
        ),
        entries: row.items.flatMap(({ journalLine }) =>
          journalLine ? [toEntry(ctx, journalLine)] : [],
        ),
      })),
      total: await tx.bankMatch.count({ where }),
    };
  }

  async cancel(tx: Tx, ctx: ActorContext, matchId: string, reason: string): Promise<void> {
    const match = await tx.bankMatch.findUnique({ where: { id: matchId } });
    if (!match) throw documentNotFound();
    await this.lock(tx, match.bankAccountId);
    await tx.bankMatchItem.deleteMany({ where: { bankMatchId: matchId } });
    await tx.bankMatch.deleteMany({ where: { id: matchId } });
    await this.documents.record(tx, ctx, 'bank_match', 'cancelled', matchId, { reason });
  }

  private async save(
    tx: Tx,
    ctx: ActorContext,
    bankAccountId: string,
    lineIds: string[],
    entryIds: string[],
    automatic: boolean,
  ): Promise<void> {
    const { organizationId, userId } = ctx;
    const { id: bankMatchId } = await tx.bankMatch.create({
      data: { organizationId, bankAccountId, automatic, createdBy: userId },
      select: { id: true },
    });
    await tx.bankMatchItem.createMany({
      data: [
        ...lineIds.map((bankStatementLineId) => ({
          organizationId,
          bankMatchId,
          bankStatementLineId,
        })),
        ...entryIds.map((journalLineId) => ({ organizationId, bankMatchId, journalLineId })),
      ],
    });
    await this.documents.record(tx, ctx, 'bank_match', 'created', bankMatchId, {
      lineIds,
      entryIds,
    });
  }

  /** Rekeningnya dikunci, supaya dua orang tidak mencocokkan baris yang sama. */
  private async lock(tx: Tx, id: string): Promise<string> {
    await this.documents.lock(tx, 'bank_account', id);
    return (await tx.bankAccount.findUniqueOrThrow({ where: { id } })).accountId;
  }
}

const openLines = (tx: Tx, bankAccountId: string): Promise<StatementLine[]> =>
  tx.bankStatementLine.findMany({
    where: { bankAccountId, bankMatchItem: null },
    orderBy: [{ txnDate: 'asc' }, { id: 'asc' }],
  });

const openEntries = (tx: Tx, accountId: string): Promise<Entry[]> =>
  tx.journalLine.findMany({
    where: { accountId, bankMatchItem: null },
    select: entrySelect,
    orderBy: [{ journal: { journalDate: 'asc' } }, { id: 'asc' }],
  });

const amountOf = ({ debit, credit }: Entry): Amount => debit.minus(credit);

const sumOf = (amounts: Amount[]): Amount =>
  amounts.reduce((sum, amount) => sum.plus(amount), ZERO);

const toLine = (line: StatementLine): StatementLineDto => ({
  id: line.id,
  date: isoDate(line.txnDate),
  description: line.description,
  reference: line.reference,
  amount: line.amount.toFixed(2),
});

const toEntry = (ctx: ActorContext, entry: Entry): BankEntryDto => ({
  id: entry.id,
  journal: { id: entry.journal.id, docNo: entry.journal.journalNo },
  date: isoDate(entry.journal.journalDate),
  businessUnit: entry.businessUnit,
  description:
    readsAllBusinessUnits(ctx.roles) || ctx.buIds.includes(entry.businessUnitId)
      ? entry.journal.description
      : null,
  amount: amountOf(entry).toFixed(2),
});

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
