import { Controller, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Prisma } from '../../generated/prisma/client.js';
import { Actor } from '../../platform/auth/auth.decorators.js';
import { sourceOf } from './journal-sources.js';
import { readableBusinessUnits } from '../../platform/auth/bu-access.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { documentNotFound } from '../../platform/documents/documents.service.js';
import { ReadEndpoint } from '../../platform/http/endpoints.js';
import {
  JournalDetailDto,
  JournalPageDto,
  type JournalRowDto,
  ListJournalsQuery,
} from './finance.dto.js';

const reference = { select: { id: true, code: true, name: true } } as const;
const link = { select: { id: true, journalNo: true } } as const;
const summary = {
  id: true,
  journalNo: true,
  journalDate: true,
  description: true,
  total: true,
  sourceType: true,
  sourceId: true,
  businessUnit: reference,
} satisfies Prisma.JournalSelect;

@ApiTags('finance')
@Controller('journals')
export class JournalsController {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  @ReadEndpoint('', {
    operationId: 'listJournals',
    summary: 'Jurnal dari yang terbaru, disaring menurut BU user',
    permission: 'finance.read',
    type: JournalPageDto,
  })
  list(@Actor() ctx: ActorContext, @Query() query: ListJournalsQuery): Promise<JournalPageDto> {
    const { search, from, to, businessUnitId, page, pageSize } = query;
    const contains = { contains: search ?? '', mode: 'insensitive' } as const;
    const where: Prisma.JournalWhereInput = {
      AND: [
        readable(ctx),
        businessUnitId ? { lines: { some: { businessUnitId } } } : {},
        search ? { OR: [{ journalNo: contains }, { description: contains }] } : {},
      ],
      journalDate: { ...(from && { gte: new Date(from) }), ...(to && { lte: new Date(to) }) },
    };
    return this.db.run(ctx, async (tx) => {
      const rows = await tx.journal.findMany({
        where,
        select: summary,
        orderBy: [{ journalDate: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return { items: rows.map(toRow), total: await tx.journal.count({ where }) };
    });
  }

  @ReadEndpoint(':id', {
    operationId: 'getJournal',
    summary: 'Jurnal beserta barisnya',
    permission: 'finance.read',
    type: JournalDetailDto,
  })
  detail(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<JournalDetailDto> {
    return this.db.run(ctx, async (tx) => {
      const journal = await tx.journal.findFirst({
        where: { AND: [{ id }, readable(ctx)] },
        select: {
          ...summary,
          createdAt: true,
          creator: { select: { displayName: true } },
          reversedJournal: link,
          reversal: link,
          lines: {
            select: {
              account: reference,
              businessUnit: reference,
              department: reference,
              job: { select: { jobNo: true } },
              debit: true,
              credit: true,
            },
            orderBy: { lineNo: 'asc' },
          },
        },
      });
      if (!journal) throw documentNotFound();
      return {
        ...toRow(journal),
        source: await sourceOf(tx, journal),
        createdAt: journal.createdAt,
        createdBy: journal.creator.displayName,
        reverses: journal.reversedJournal,
        reversedBy: journal.reversal,
        lines: journal.lines.map(({ job, ...line }) => ({
          ...line,
          jobNo: job?.jobNo ?? null,
          debit: line.debit.toFixed(2),
          credit: line.credit.toFixed(2),
        })),
      };
    });
  }
}

/** Jurnal antar BU terlihat oleh kedua BU, lengkap, karena separuhnya saja tidak seimbang. */
function readable(ctx: ActorContext): Prisma.JournalWhereInput {
  const businessUnitId = readableBusinessUnits(ctx);
  return businessUnitId ? { lines: { some: { businessUnitId } } } : {};
}

function toRow(row: Prisma.JournalGetPayload<{ select: typeof summary }>): JournalRowDto {
  const { id, journalNo, journalDate, description, total, sourceType, sourceId } = row;
  return {
    id,
    journalNo,
    journalDate: journalDate.toISOString().slice(0, 10),
    description,
    businessUnit: row.businessUnit,
    total: total.toFixed(2),
    sourceType,
    sourceId,
  };
}
