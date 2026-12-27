import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../../platform/audit/audit.service.js';
import { readableBusinessUnits } from '../../platform/auth/bu-access.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import { documentNotFound, today } from '../../platform/documents/documents.service.js';
import type { AccountType, CashFlowGroup } from '../finance/finance.dto.js';
import { ALLOCATION_PURPOSES } from '../finance/posting-rules.service.js';
import { reference } from '../inventory/stock-select.js';
import { toCsv } from '../reports/report-csv.js';
import type {
  LedgerDto,
  LedgerEntryDto,
  LedgerQuery,
  StatementDto,
  StatementKey,
  StatementQuery,
  StatementRowDto,
  StatementRowKind,
} from './statements.dto.js';

type Amount = InstanceType<typeof Decimal>;

/** Saldo debit satu akun di satu BU. Yang `profit` tanpa jurnal penutup tahun. */
interface AccountRow {
  accountId: string;
  label: string;
  type: AccountType;
  /** Beban pokok, dari akun yang diisi atau dibagi oleh biaya produksi dan proyek. */
  direct: boolean;
  cash: boolean;
  cashFlow: CashFlowGroup | null;
  unit: string;
  opening: Amount;
  debit: Amount;
  credit: Amount;
  profit: Amount;
}

interface Unit {
  id: string;
  code: string;
}

const ZERO = new Decimal(0);

const TITLES: Record<StatementKey, string> = {
  'neraca-saldo': 'Neraca saldo',
  'laba-rugi': 'Laba rugi',
  neraca: 'Neraca',
  'arus-kas': 'Arus kas',
};

/** Laporan keuangan dari buku besar (REQ-24.4). Setiap angkanya bisa dibuka di buku besarnya. */
@Injectable()
export class Statements {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  async statement(
    tx: Tx,
    ctx: ActorContext,
    key: StatementKey,
    { from, to, businessUnitId }: StatementQuery,
  ): Promise<StatementDto> {
    const end = to ?? (await today(tx));
    // Neraca menghitung saldo sejak awal, jadi tidak punya tanggal awal.
    const start = key === 'neraca' ? null : (from ?? `${end.slice(0, 4)}-01-01`);
    if (start && start > end) {
      throw new BadRequestException({
        code: 'DATES_INVALID',
        message: 'Tanggal awal harus sebelum tanggal akhir',
      });
    }
    const units = await tx.businessUnit.findMany({
      where: {
        AND: [{ id: readableBusinessUnits(ctx) }, businessUnitId ? { id: businessUnitId } : {}],
      },
      select: { id: true, code: true, name: true },
      orderBy: { code: 'asc' },
    });
    const rows = await accountsOf(tx, units, start, end);
    const { columns, rows: body } = {
      'neraca-saldo': () => trialBalance(rows),
      'laba-rugi': () => profitLoss(rows, units),
      neraca: () => balanceSheet(rows, units),
      'arus-kas': () => cashFlow(rows, units),
    }[key]();
    return {
      key,
      title: TITLES[key],
      from: start,
      to: end,
      asOf: new Date(),
      businessUnits: units.map(({ name }) => name),
      columns,
      rows: body,
    };
  }

  /** Isi yang sama dengan di layar. Setiap ekspor tercatat di audit. */
  async export(
    tx: Tx,
    ctx: ActorContext,
    key: StatementKey,
    query: StatementQuery,
  ): Promise<{ filename: string; content: string }> {
    const { title, asOf, businessUnits, columns, rows, from, to } = await this.statement(
      tx,
      ctx,
      key,
      query,
    );
    await this.audit.record(tx, ctx, {
      action: 'report.exported',
      actorUserId: ctx.userId,
      entityType: 'report',
      details: { key, rows: rows.length, from, to },
    });
    const content = toCsv(
      {
        title,
        asOf,
        businessUnits,
        columns: [
          { label: 'Akun', type: 'text' },
          ...columns.map((label) => ({ label, type: 'money' as const })),
        ],
        rows: rows.map(({ label, amounts }) => [
          label,
          ...columns.map((_, i) => amounts[i] ?? null),
        ]),
        totals: [],
      },
      { from: from ?? undefined, to },
    );
    return { filename: `${key}-${to}.csv`, content };
  }

  /** Mutasi satu akun. Jurnal penutup tahun ikut, karena ini isi akun yang sebenarnya. */
  async ledger(tx: Tx, ctx: ActorContext, query: LedgerQuery): Promise<LedgerDto> {
    const { accountId, businessUnitId, page, pageSize } = query;
    const account = await tx.account.findUnique({ where: { id: accountId }, ...reference });
    if (!account) throw documentNotFound();
    const units = await tx.businessUnit.findMany({
      where: {
        AND: [{ id: readableBusinessUnits(ctx) }, businessUnitId ? { id: businessUnitId } : {}],
      },
      select: { id: true },
    });
    const ids = units.map(({ id }) => id);
    const from = query.from ?? '0001-01-01';
    const to = query.to ?? '9999-12-31';
    const [sums] = await tx.$queryRaw<{ opening: Amount; closing: Amount; total: number }[]>`
      select coalesce(sum(amount) filter (where journal_date < ${from}::date), 0) as opening,
             coalesce(sum(amount), 0) as closing,
             count(*) filter (where journal_date >= ${from}::date)::int as total
        from finance.ledger_line
       where account_id = ${accountId}::uuid and business_unit_id = any(${ids}::uuid[])
         and journal_date <= ${to}::date`;
    const { opening, closing, total } = sums!;
    const items = await tx.$queryRaw<
      (Omit<LedgerEntryDto, 'debit' | 'credit' | 'balance'> & {
        debit: Amount;
        credit: Amount;
        running: Amount;
      })[]
    >`
      select l.id, l.journal_id as "journalId", j.journal_no as "journalNo",
             l.journal_date::text as "journalDate", j.description, u.code as "businessUnit",
             l.debit, l.credit,
             sum(l.amount) over (order by l.journal_date, l.id) as running
        from finance.ledger_line l
        join finance.journal j on j.id = l.journal_id
        join core.business_unit u on u.id = l.business_unit_id
       where l.account_id = ${accountId}::uuid and l.business_unit_id = any(${ids}::uuid[])
         and l.journal_date between ${from}::date and ${to}::date
       order by l.journal_date, l.id
       limit ${pageSize} offset ${(page - 1) * pageSize}`;
    return {
      account,
      opening: opening.toFixed(2),
      closing: closing.toFixed(2),
      items: items.map(({ running, debit, credit, ...item }) => ({
        ...item,
        debit: debit.toFixed(2),
        credit: credit.toFixed(2),
        balance: opening.plus(running).toFixed(2),
      })),
      total,
    };
  }
}

/** `from` null berarti sejak awal. */
const accountsOf = (tx: Tx, units: Unit[], from: string | null, to: string) =>
  tx.$queryRaw<AccountRow[]>`
    select a.id as "accountId", a.code || ' ' || a.name as label, a.type,
           a.cash_flow as "cashFlow", s.unit, s.opening, s.debit, s.credit, s.profit,
           a.cost_pool is not null or exists (
             select from finance.posting_rule r
              where r.account_id = a.id
                and r.purpose = any(${[...ALLOCATION_PURPOSES, 'PROJECT_LOSS']}::text[])) as direct,
           exists (select from finance.bank_account b where b.account_id = a.id) as cash
      from (select account_id, business_unit_id as unit,
                   coalesce(sum(amount) filter (where before), 0) as opening,
                   coalesce(sum(debit) filter (where not before), 0) as debit,
                   coalesce(sum(credit) filter (where not before), 0) as credit,
                   coalesce(sum(amount) filter (where not before and not year_closing), 0) as profit
              from (select l.*, l.journal_date < coalesce(${from}::date, '-infinity') as before
                      from finance.ledger_line l
                     where l.business_unit_id = any(${units.map(({ id }) => id)}::uuid[])
                       and l.journal_date <= ${to}::date) l
             group by account_id, business_unit_id) s
      join finance.account a on a.id = s.account_id
     order by a.code, s.unit`;

type Body = Pick<StatementDto, 'columns' | 'rows'>;

const closingOf = ({ opening, debit, credit }: AccountRow): Amount =>
  opening.plus(debit).minus(credit);

function trialBalance(rows: AccountRow[]): Body {
  const table = new Table(4);
  table.accounts(rows, (row) => [row.opening, row.debit, row.credit, closingOf(row)]);
  table.total(
    'Jumlah',
    rows.map((row) => [row.opening, row.debit, row.credit, closingOf(row)]),
  );
  return { columns: ['Saldo awal', 'Debit', 'Kredit', 'Saldo akhir'], rows: table.rows };
}

function profitLoss(rows: AccountRow[], units: Unit[]): Body {
  const { columns, spread, table } = perUnit(units);
  // Pendapatan ditampilkan positif, jadi tandanya dibalik.
  const section = (title: string, own: AccountRow[], sign: 1 | -1) => {
    const amounts = (row: AccountRow) => spread(row.unit, row.profit.times(sign));
    if (own.length === 0) return [];
    table.section(title);
    table.accounts(own, amounts);
    table.total(`Jumlah ${title.toLowerCase()}`, own.map(amounts));
    return own.map((row) => spread(row.unit, row.profit.negated()));
  };
  const expense = rows.filter(({ type }) => type === 'EXPENSE');
  const gross = [
    ...section(
      'Pendapatan',
      rows.filter(({ type }) => type === 'REVENUE'),
      -1,
    ),
    ...section(
      'Beban pokok',
      expense.filter(({ direct }) => direct),
      1,
    ),
  ];
  table.total('Laba kotor', gross);
  const other = section(
    'Beban lain',
    expense.filter(({ direct }) => !direct),
    1,
  );
  table.total('Laba bersih', [...gross, ...other]);
  return { columns, rows: table.rows };
}

function balanceSheet(rows: AccountRow[], units: Unit[]): Body {
  const { columns, spread, table } = perUnit(units);
  const section = (title: string, type: AccountType, sign: 1 | -1, extra: StatementLine[] = []) => {
    const own = rows.filter((row) => row.type === type);
    const amounts = (row: AccountRow) => spread(row.unit, closingOf(row).times(sign));
    table.section(title);
    table.accounts(own, amounts);
    extra.forEach(({ label, amounts: values }) => table.line(label, values));
    table.total(`Jumlah ${title.toLowerCase()}`, [
      ...own.map(amounts),
      ...extra.flatMap(({ amounts: values }) => values),
    ]);
  };
  // Termasuk jurnal penutup, jadi tahun yang sudah ditutup tidak terhitung dua kali.
  const earnings = rows
    .filter(({ type }) => type === 'REVENUE' || type === 'EXPENSE')
    .map((row) => spread(row.unit, closingOf(row).negated()));
  // Setiap jurnal seimbang, tetapi yang menyentuh dua BU tidak seimbang di masing-masing BU.
  const between = rows.map((row) => spread(row.unit, closingOf(row)));
  const uneven = units.some((_, index) => !sumAt(between, index).isZero());
  section('Aset', 'ASSET', 1);
  section('Kewajiban', 'LIABILITY', -1);
  section('Ekuitas', 'EQUITY', -1, [
    { label: 'Laba rugi yang belum ditutup', amounts: earnings },
    ...(uneven ? [{ label: 'Saldo antar BU', amounts: between }] : []),
  ]);
  table.total('Jumlah kewajiban dan ekuitas', [
    ...rows
      .filter(({ type }) => type === 'LIABILITY' || type === 'EQUITY')
      .map((row) => spread(row.unit, closingOf(row).negated())),
    ...earnings,
    ...between,
  ]);
  return { columns, rows: table.rows };
}

/** Metode tidak langsung (K-24): laba bersih, lalu perubahan setiap akun neraca selain kas. */
function cashFlow(rows: AccountRow[], units: Unit[]): Body {
  const { columns, spread, table } = perUnit(units);
  const sheet = rows.filter(({ type }) => type !== 'REVENUE' && type !== 'EXPENSE');
  const profit = rows
    .filter((row) => !sheet.includes(row))
    .map((row) => spread(row.unit, row.profit.negated()));
  // Kenaikan aset memakai kas, kenaikan kewajiban dan ekuitas menambahnya.
  const amounts = (row: AccountRow) => spread(row.unit, row.profit.negated());
  const all = [...profit];
  const section = (title: string, group: CashFlowGroup, first: Amount[][] = []) => {
    const own = sheet.filter((row) => !row.cash && groupOf(row) === group);
    if (own.length === 0 && first.length === 0) return;
    table.section(title);
    if (first.length > 0) table.line('Laba bersih', first);
    table.accounts(own, amounts);
    table.total(`Jumlah ${title.toLowerCase()}`, [...first, ...own.map(amounts)]);
    all.push(...own.map(amounts));
  };
  const cash = rows.filter((row) => row.cash);
  const opening = cash.map((row) => spread(row.unit, row.opening));
  const closing = cash.map((row) => spread(row.unit, closingOf(row)));
  section('Arus kas operasi', 'OPERATING', profit);
  section('Arus kas investasi', 'INVESTING');
  section('Arus kas pendanaan', 'FINANCING');
  const change = cash.map((row) => spread(row.unit, row.debit.minus(row.credit)));
  const between = columns.map((_, index) => sumAt(change, index).minus(sumAt(all, index)));
  if (between.some((amount) => !amount.isZero())) table.line('Saldo antar BU', [between]);
  table.total('Kenaikan (penurunan) kas', change);
  table.line('Kas awal', opening);
  table.total('Kas akhir', closing);
  return { columns, rows: table.rows };
}

const groupOf = ({ cashFlow, type }: AccountRow): CashFlowGroup =>
  cashFlow ?? (type === 'EQUITY' ? 'FINANCING' : 'OPERATING');

interface StatementLine {
  label: string;
  amounts: Amount[][];
}

const total = (amounts: Amount[]): Amount =>
  amounts.reduce((sum, amount) => sum.plus(amount), ZERO);

const sumAt = (rows: Amount[][], index: number): Amount =>
  total(rows.map((amounts) => amounts[index] ?? ZERO));

/** Satu kolom per BU, ditambah jumlahnya bila lebih dari satu. */
function perUnit(units: Unit[]) {
  const columns = units.map(({ code }) => code);
  if (units.length > 1) columns.push('Jumlah');
  const spread = (unit: string, amount: Amount): Amount[] =>
    columns.map((_, index) =>
      index === units.length || units[index]?.id === unit ? amount : ZERO,
    );
  return { columns, spread, table: new Table(columns.length) };
}

class Table {
  readonly rows: StatementRowDto[] = [];

  constructor(private readonly width: number) {}

  section(label: string): void {
    this.rows.push({ kind: 'SECTION', label, accountId: null, amounts: [] });
  }

  /** Satu baris per akun, walau isinya dari beberapa BU. Yang seluruhnya nol tidak ditampilkan. */
  accounts(rows: AccountRow[], amounts: (row: AccountRow) => Amount[]): void {
    for (const accountId of new Set(rows.map((row) => row.accountId))) {
      const own = rows.filter((row) => row.accountId === accountId);
      this.push('LINE', own[0]!.label, own.map(amounts), accountId);
    }
  }

  line(label: string, amounts: Amount[][]): void {
    this.push('LINE', label, amounts);
  }

  total(label: string, amounts: Amount[][]): void {
    this.push('TOTAL', label, amounts);
  }

  private push(
    kind: StatementRowKind,
    label: string,
    rows: Amount[][],
    accountId: string | null = null,
  ): void {
    const amounts = Array.from({ length: this.width }, (_, index) => sumAt(rows, index));
    if (accountId && amounts.every((amount) => amount.isZero())) return;
    this.rows.push({ kind, label, accountId, amounts: amounts.map((amount) => amount.toFixed(2)) });
  }
}
