import { BadRequestException, Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { ApprovalService } from '../../platform/approval/approval.service.js';
import { assertCanActIn, readableBusinessUnits } from '../../platform/auth/bu-access.js';
import { permissionsOf } from '../../platform/auth/roles.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import {
  assertEditable,
  documentNotFound,
  DocumentsService,
  EDITABLE,
  today,
  wrongStatus,
} from '../../platform/documents/documents.service.js';
import { needsDirector, rupiah, totalOf } from '../../platform/money/amounts.js';
import { reference } from '../inventory/stock-select.js';
import type { CreatedDocumentDto } from '../inventory/transfers.dto.js';
import { MasterRecords } from '../master-data/master-records.service.js';
import type { ReferenceDto } from '../master-data/organization.dto.js';
import { JournalService } from './journal.service.js';
import type {
  CancelManualJournalDto,
  ListManualJournalsQuery,
  ManualJournalCommand,
  ManualJournalDetailDto,
  ManualJournalPageDto,
  ManualJournalRowDto,
  ManualJournalStatus,
  SaveManualJournalDto,
  UpdateManualJournalDto,
} from './manual-journals.dto.js';
import { CONTROLLED_PURPOSES } from './posting-rules.service.js';

const summary = {
  id: true,
  documentNo: true,
  status: true,
  businessUnit: reference,
  journalDate: true,
  description: true,
  total: true,
} as const satisfies Prisma.ManualJournalSelect;

const full = {
  ...summary,
  businessUnitId: true,
  journal: { select: { id: true, journalNo: true } },
  createdAt: true,
  creator: { select: { displayName: true } },
  version: true,
  lines: {
    include: { account: reference, businessUnit: reference, department: reference },
    orderBy: { lineNo: 'asc' },
  },
} as const satisfies Prisma.ManualJournalSelect;

type Row = Prisma.ManualJournalGetPayload<{ select: typeof summary }>;
type Full = Prisma.ManualJournalGetPayload<{ select: typeof full }>;

/** Jurnal manual, disetujui Finance lain dan Direktur di atas batas nilainya (K-21). */
@Injectable()
export class ManualJournals implements OnModuleInit {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(JournalService) private readonly journals: JournalService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  onModuleInit(): void {
    const setStatus = async (tx: Tx, id: string, status: ManualJournalStatus) => {
      await tx.manualJournal.update({
        where: { id, status: 'SUBMITTED' },
        data: { status, version: { increment: 1 } },
      });
    };
    this.approvals.register('MJ', {
      onApproved: (tx, ctx, { docId }) => this.post(tx, ctx, docId),
      onRejected: (tx, _, { docId }) => setStatus(tx, docId, 'REJECTED'),
      onWithdrawn: (tx, _, { docId }) => setStatus(tx, docId, 'DRAFT'),
    });
  }

  async list(
    tx: Tx,
    ctx: ActorContext,
    { search, status, page, pageSize }: ListManualJournalsQuery,
  ): Promise<ManualJournalPageDto> {
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.ManualJournalWhereInput = {
      businessUnitId: readableBusinessUnits(ctx),
      ...(status && { status }),
      ...(search && {
        OR: [
          { documentNo: contains },
          { description: contains },
          { lines: { some: { account: { OR: [{ code: contains }, { name: contains }] } } } },
        ],
      }),
    };
    const rows = await tx.manualJournal.findMany({
      where,
      select: summary,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items: rows.map(toRow), total: await tx.manualJournal.count({ where }) };
  }

  /** Akun aktif yang boleh dipakai jurnal manual. */
  async accounts(tx: Tx): Promise<ReferenceDto[]> {
    return tx.account.findMany({
      where: { active: true, ...NOT_CONTROLLED },
      ...reference,
      orderBy: { code: 'asc' },
    });
  }

  async detail(tx: Tx, ctx: ActorContext, id: string): Promise<ManualJournalDetailDto> {
    const row = await tx.manualJournal.findFirst({
      where: { id, businessUnitId: readableBusinessUnits(ctx) },
      select: full,
    });
    if (!row) throw documentNotFound();
    const decidableStepId = await this.approvals.decidableStepOf(tx, ctx, id);
    return {
      ...toRow(row),
      journal: row.journal && { id: row.journal.id, docNo: row.journal.journalNo },
      lines: row.lines.map((line) => ({
        id: line.id,
        account: line.account,
        businessUnit: line.businessUnit,
        department: line.department,
        debit: line.debit.toFixed(2),
        credit: line.credit.toFixed(2),
      })),
      createdBy: row.creator.displayName,
      createdAt: row.createdAt,
      version: row.version,
      // Yang diminta memutuskan bukan pengajunya, jadi tidak bisa menarik.
      commands: decidableStepId ? [] : commandsFor(ctx, row),
      decidableStepId,
      approvals: await this.approvals.history(tx, 'MJ', id),
    };
  }

  async create(tx: Tx, ctx: ActorContext, body: SaveManualJournalDto): Promise<CreatedDocumentDto> {
    const { lines, ...data } = await this.contentOf(tx, ctx, body);
    const { organizationId } = ctx;
    const documentNo = await this.documents.nextNumber(tx, ctx, 'MJ', body.businessUnitId);
    const { id } = await tx.manualJournal.create({
      data: { ...data, organizationId, documentNo, createdBy: ctx.userId },
      select: { id: true },
    });
    await tx.manualJournalLine.createMany({
      data: lines.map((line) => ({ ...line, organizationId, manualJournalId: id })),
    });
    await this.documents.record(tx, ctx, 'manual_journal', 'created', id, { documentNo });
    return { id, docNo: documentNo };
  }

  async update(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, ...body }: UpdateManualJournalDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertEditable(row.status);
    const { lines, ...data } = await this.contentOf(tx, ctx, body);
    const { organizationId } = ctx;
    await tx.manualJournalLine.deleteMany({ where: { manualJournalId: id } });
    await tx.manualJournalLine.createMany({
      data: lines.map((line) => ({ ...line, organizationId, manualJournalId: id })),
    });
    await tx.manualJournal.update({
      where: { id },
      data: { ...data, version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'manual_journal', 'updated', id);
  }

  async submit(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    assertEditable(row.status);
    await assertUsable(
      tx,
      row.lines.map(({ accountId }) => accountId),
    );
    await this.approvals.submit(tx, ctx, {
      docType: 'MJ',
      docId: id,
      docNo: row.documentNo,
      title: `Jurnal manual: ${row.description}`.slice(0, 200),
      amount: row.total.toFixed(),
      businessUnitId: row.businessUnitId,
      steps: [
        { role: 'FINANCE' },
        ...(needsDirector(row.total) ? [{ role: 'DIRECTOR' } as const] : []),
      ],
    });
    await tx.manualJournal.update({
      where: { id },
      data: { status: 'SUBMITTED', version: { increment: 1 } },
    });
  }

  withdraw(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    return this.approvals.withdraw(tx, ctx, 'MJ', id);
  }

  async cancel(
    tx: Tx,
    ctx: ActorContext,
    id: string,
    { version, reason }: CancelManualJournalDto,
  ): Promise<void> {
    const row = await this.lock(tx, ctx, id, version);
    if (![...EDITABLE, 'POSTED'].includes(row.status)) {
      throw wrongStatus('Jurnal ini tidak bisa dibatalkan sekarang');
    }
    if (row.journal) {
      await this.journals.reverse(tx, ctx, row.journal.id, {
        journalDate: await today(tx),
        description: `Batal ${row.documentNo}: ${row.description}`,
      });
    }
    await tx.manualJournal.update({
      where: { id },
      data: { status: 'CANCELLED', version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'manual_journal', 'cancelled', id, { reason });
  }

  private async post(tx: Tx, ctx: ActorContext, id: string): Promise<void> {
    const row = await tx.manualJournal.findUniqueOrThrow({ where: { id }, select: full });
    // Aturan postingnya bisa berubah selama menunggu keputusan.
    await assertUsable(
      tx,
      row.lines.map(({ accountId }) => accountId),
    );
    const journal = await this.journals.post(tx, ctx, {
      journalDate: isoDate(row.journalDate),
      businessUnitId: row.businessUnitId,
      description: row.description,
      source: { type: 'MANUAL_JOURNAL', id },
      lines: row.lines.map(({ accountId, businessUnitId, departmentId, debit, credit }) => ({
        accountId,
        businessUnitId,
        departmentId,
        debit: debit.toFixed(),
        credit: credit.toFixed(),
      })),
    });
    await tx.manualJournal.update({
      where: { id, status: 'SUBMITTED' },
      data: { status: 'POSTED', journalId: journal.id, version: { increment: 1 } },
    });
    await this.documents.record(tx, ctx, 'manual_journal', 'posted', id);
  }

  private async contentOf(tx: Tx, ctx: ActorContext, body: SaveManualJournalDto) {
    const { businessUnitId, journalDate, description, lines } = body;
    assertCanActIn(ctx, businessUnitId);
    if (journalDate > (await today(tx))) {
      throw invalid('DATE_IN_FUTURE', 'Tanggal jurnal tidak boleh lebih dari hari ini');
    }
    for (const line of lines) {
      assertCanActIn(ctx, line.businessUnitId);
      if (Number(line.debit) > 0 === Number(line.credit) > 0) {
        throw invalid('LINE_SIDE', 'Isi debit atau kredit di setiap baris, tidak keduanya');
      }
      if (line.departmentId) await this.records.requireActive(tx, 'department', line.departmentId);
    }
    await assertUsable(
      tx,
      lines.map(({ accountId }) => accountId),
    );
    const debit = totalOf(lines.map((line) => new Decimal(line.debit)));
    const gap = debit.minus(totalOf(lines.map((line) => new Decimal(line.credit))));
    if (!gap.isZero()) {
      throw invalid('UNBALANCED', `Debit dan kredit berbeda ${rupiah(gap.abs())}`);
    }
    return {
      businessUnitId,
      journalDate: new Date(journalDate),
      description,
      total: debit,
      lines: lines.map((line, index) => ({ ...line, lineNo: index + 1 })),
    };
  }

  private async lock(tx: Tx, ctx: ActorContext, id: string, version: number): Promise<Full> {
    await this.documents.lock(tx, 'manual_journal', id, version);
    const row = await tx.manualJournal.findUniqueOrThrow({ where: { id }, select: full });
    assertCanActIn(ctx, row.businessUnitId);
    return row;
  }
}

/** Aturan yang nonaktif ikut dihitung, karena saldonya dari buku pembantu masih ada di akun itu. */
const NOT_CONTROLLED: Prisma.AccountWhereInput = {
  postingRules: { none: { purpose: { in: [...CONTROLLED_PURPOSES] } } },
};

async function assertUsable(tx: Tx, accountIds: string[]): Promise<void> {
  const ids = [...new Set(accountIds)];
  const accounts = await tx.account.findMany({
    where: { id: { in: ids } },
    include: {
      postingRules: { where: { purpose: { in: [...CONTROLLED_PURPOSES] } }, take: 1 },
    },
  });
  if (accounts.length < ids.length || accounts.some(({ active }) => !active)) {
    throw invalid('ACCOUNT_UNKNOWN', 'Ada akun yang tidak dikenal atau nonaktif');
  }
  const controlled = accounts.find(({ postingRules }) => postingRules.length > 0);
  if (controlled) {
    throw invalid(
      'ACCOUNT_CONTROLLED',
      `Akun ${controlled.code} ${controlled.name} dikendalikan modul lain. Ubah lewat transaksinya, supaya buku pembantunya tetap cocok.`,
    );
  }
}

function commandsFor(ctx: ActorContext, { status, businessUnitId }: Full): ManualJournalCommand[] {
  const manages =
    permissionsOf(ctx.roles).includes('manual-journal.manage') &&
    ctx.buIds.includes(businessUnitId);
  if (!manages) return [];
  if (EDITABLE.includes(status)) return ['update', 'submit', 'cancel'];
  if (status === 'SUBMITTED') return ['withdraw'];
  return status === 'POSTED' ? ['cancel'] : [];
}

const toRow = (row: Row): ManualJournalRowDto => ({
  id: row.id,
  documentNo: row.documentNo,
  status: row.status as ManualJournalStatus,
  businessUnit: row.businessUnit,
  journalDate: isoDate(row.journalDate),
  description: row.description,
  total: row.total.toFixed(2),
});

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

const invalid = (code: string, message: string) => new BadRequestException({ code, message });
