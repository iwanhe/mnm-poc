import { ConflictException, Inject, Injectable } from '@nestjs/common';
import type { ActorContext } from '../../platform/db/actor-context.js';
import type { Tx } from '../../platform/db/db.service.js';
import { Decimal } from '../../platform/db/sql.js';
import { NumberingService } from '../../platform/numbering/numbering.service.js';
import type { ProjectCostType } from '../engineering/project-budgets.dto.js';

export interface JournalLineInput {
  accountId: string;
  businessUnitId: string;
  departmentId?: string | null | undefined;
  /** Hanya untuk baris barang dalam proses: jumlahnya per Job adalah saldo WIP Job itu. */
  jobId?: string | null | undefined;
  /** Hanya untuk baris biaya proyek: jumlahnya per pekerjaan adalah biaya aktualnya. */
  wbsId?: string | null | undefined;
  projectCostType?: ProjectCostType | null | undefined;
  /** Rupiah, maksimal 2 desimal. Isi salah satu; sisi lainnya '0'. */
  debit: string;
  credit: string;
}

export interface JournalInput {
  /** `YYYY-MM-DD` menurut kalender Jakarta. */
  journalDate: string;
  /** BU pemilik dokumen sumber; menentukan nomor jurnal. */
  businessUnitId: string;
  description: string;
  /** Satu sumber hanya bisa punya satu jurnal. */
  source: { type: string; id: string };
  lines: JournalLineInput[];
}

export interface PostedJournal {
  id: string;
  journalNo: string;
}

/**
 * Satu-satunya penulis buku besar. Dipanggil di transaksi yang sama dengan dokumen sumbernya.
 * Keseimbangan, periode, dan larangan mengubah jurnal juga ditegakkan trigger database.
 */
@Injectable()
export class JournalService {
  constructor(@Inject(NumberingService) private readonly numbering: NumberingService) {}

  post(tx: Tx, ctx: ActorContext, input: JournalInput): Promise<PostedJournal> {
    return this.write(tx, ctx, input);
  }

  /** Jurnal balik dengan sisi debit dan kredit ditukar. Jurnal asalnya tidak berubah. */
  async reverse(
    tx: Tx,
    ctx: ActorContext,
    journalId: string,
    input: Pick<JournalInput, 'journalDate' | 'description'>,
  ): Promise<PostedJournal> {
    const original = await tx.journal.findUniqueOrThrow({
      where: { id: journalId },
      include: {
        lines: {
          include: { bankMatchItem: { select: { id: true } } },
          orderBy: { lineNo: 'asc' },
        },
        reversal: true,
      },
    });
    if (original.reversal) {
      throw new ConflictException({
        code: 'ALREADY_REVERSED',
        message: `Jurnal ${original.journalNo} sudah dibalik oleh ${original.reversal.journalNo}`,
      });
    }
    if (original.lines.some(({ bankMatchItem }) => bankMatchItem)) {
      throw new ConflictException({
        code: 'RECONCILED',
        message: `Jurnal ${original.journalNo} sudah dicocokkan dengan mutasi bank. Batalkan dulu pencocokannya.`,
      });
    }
    return this.write(
      tx,
      ctx,
      {
        ...input,
        businessUnitId: original.businessUnitId,
        source: { type: 'JOURNAL_REVERSAL', id: original.id },
        lines: original.lines.map(({ debit, credit, ...line }) => ({
          accountId: line.accountId,
          businessUnitId: line.businessUnitId,
          departmentId: line.departmentId,
          jobId: line.jobId,
          wbsId: line.wbsId,
          projectCostType: line.projectCostType as ProjectCostType | null,
          debit: credit.toFixed(),
          credit: debit.toFixed(),
        })),
      },
      original.id,
    );
  }

  private async write(
    tx: Tx,
    ctx: ActorContext,
    { journalDate, businessUnitId, description, source, lines }: JournalInput,
    reversedJournalId: string | null = null,
  ): Promise<PostedJournal> {
    const total = totalOf(lines, 'debit');
    if (!total.equals(totalOf(lines, 'credit'))) {
      throw new Error(`Jurnal ${source.type} tidak seimbang`);
    }
    await assertJobsOpen(tx, lines);
    await assertProjectsOpen(tx, lines);
    const fiscalPeriodId = await openPeriod(tx, journalDate);
    const { code } = await tx.businessUnit.findUniqueOrThrow({ where: { id: businessUnitId } });
    const journalNo = await this.numbering.next(tx, ctx, 'JV', code, journalDate);
    const { organizationId } = ctx;
    const { id } = await tx.journal.create({
      data: {
        organizationId,
        journalNo,
        journalDate: new Date(journalDate),
        fiscalPeriodId,
        businessUnitId,
        description,
        sourceType: source.type,
        sourceId: source.id,
        reversedJournalId,
        total,
        createdBy: ctx.userId,
      },
      select: { id: true },
    });
    await tx.journalLine.createMany({
      data: lines.map((line, index) => ({
        ...line,
        departmentId: line.departmentId ?? null,
        jobId: line.jobId ?? null,
        wbsId: line.wbsId ?? null,
        projectCostType: line.projectCostType ?? null,
        organizationId,
        journalId: id,
        lineNo: index + 1,
      })),
    });
    return { id, journalNo };
  }
}

const totalOf = (lines: JournalLineInput[], side: 'debit' | 'credit') =>
  lines.reduce((sum, line) => sum.plus(line[side]), new Decimal(0));

/** Job yang sudah ditutup WIP-nya nol, dan harus tetap nol (REQ-19.7). */
async function assertJobsOpen(tx: Tx, lines: JournalLineInput[]): Promise<void> {
  const ids = [...new Set(lines.flatMap(({ jobId }) => jobId ?? []))].sort();
  if (ids.length === 0) return;
  const jobs = await tx.$queryRaw<{ jobNo: string; status: string }[]>`
    select job_no as "jobNo", status from production.job
     where id = any(${ids}::uuid[]) order by id for share`;
  const closed = jobs.find(({ status }) => status === 'CLOSED');
  if (closed) {
    throw new ConflictException({
      code: 'JOB_CLOSED',
      message: `Job ${closed.jobNo} sudah ditutup. Buka kembali dulu untuk mencatat biayanya.`,
    });
  }
}

/** Biaya proyek yang sudah ditutup tidak bisa berubah lagi. */
async function assertProjectsOpen(tx: Tx, lines: JournalLineInput[]): Promise<void> {
  const ids = [...new Set(lines.flatMap(({ wbsId }) => wbsId ?? []))];
  if (ids.length === 0) return;
  const projects = await tx.$queryRaw<{ projectNo: string; status: string }[]>`
    select project_no as "projectNo", status from engineering.project
     where id in (select project_id from engineering.wbs where id = any(${ids}::uuid[]))
     order by id for share`;
  const closed = projects.find(({ status }) => status !== 'ACTIVE');
  if (closed) {
    throw new ConflictException({
      code: 'PROJECT_CLOSED',
      message: `Proyek ${closed.projectNo} sedang tidak berjalan, jadi biayanya tidak bisa dicatat`,
    });
  }
}

/** Mengunci periode, sehingga tidak bisa ditutup sebelum transaksi ini selesai. */
async function openPeriod(tx: Tx, date: string): Promise<string> {
  const [period] = await tx.$queryRaw<{ id: string; status: string }[]>`
    select id, status from finance.fiscal_period
     where month = date_trunc('month', ${date}::date)::date
       for share`;
  if (!period) {
    throw new ConflictException({
      code: 'PERIOD_MISSING',
      message: `Periode akuntansi untuk tanggal ${date} belum dibuka. Hubungi Finance.`,
    });
  }
  if (period.status !== 'OPEN') {
    throw new ConflictException({
      code: 'PERIOD_CLOSED',
      message: `Periode akuntansi untuk tanggal ${date} sudah ditutup`,
    });
  }
  return period.id;
}
