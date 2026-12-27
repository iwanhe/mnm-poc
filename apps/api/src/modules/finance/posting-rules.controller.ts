import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Inject,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Prisma } from '../../generated/prisma/client.js';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import {
  CreateMaster,
  ListMaster,
  SetMasterActive,
  UpdateMaster,
} from '../master-data/master-endpoints.js';
import { MasterRecords, matching } from '../master-data/master-records.service.js';
import { SetActiveDto } from '../master-data/organization.dto.js';
import {
  CreatePostingRuleDto,
  ListPostingRulesQuery,
  PostingRulePageDto,
  JOB_PURPOSES,
  type PostingPurpose,
  UpdatePostingRuleDto,
} from './finance.dto.js';
import { PostingRules } from './posting-rules.service.js';

const MANAGE = 'finance-setup.manage';
const reference = { select: { id: true, code: true, name: true } } as const;

/** Cara memilih aturan yang berlaku ada di `PostingRules`. */
@ApiTags('finance')
@Controller('posting-rules')
export class PostingRulesController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
    @Inject(PostingRules) private readonly rules: PostingRules,
  ) {}

  @ListMaster('PostingRule', PostingRulePageDto, 'PostingRules', 'finance.read')
  list(
    @Actor() ctx: ActorContext,
    @Query() query: ListPostingRulesQuery,
  ): Promise<PostingRulePageDto> {
    const { page, pageSize, active, search, purpose } = query;
    const either = matching({ ...query, active: undefined });
    const where: Prisma.PostingRuleWhereInput = {
      ...(active !== undefined && { active }),
      ...(purpose && { purpose }),
      ...(search && { OR: [{ account: either }, { itemCategory: either }] }),
    };
    return this.db.run(ctx, async (tx) => {
      const rows = await tx.postingRule.findMany({
        where,
        select: {
          id: true,
          purpose: true,
          reasonCode: reference,
          itemCategory: reference,
          businessUnit: reference,
          account: reference,
          active: true,
          version: true,
        },
        orderBy: [{ purpose: query.sort.startsWith('-') ? 'desc' : 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return {
        items: rows.map((row) => ({ ...row, purpose: row.purpose as PostingPurpose })),
        total: await tx.postingRule.count({ where }),
      };
    });
  }

  @CreateMaster('PostingRule', MANAGE)
  create(@Actor() ctx: ActorContext, @Body() body: CreatePostingRuleDto): Promise<void> {
    const { purpose, accountId } = body;
    const reasonCodeId = body.reasonCodeId ?? null;
    const itemCategoryId = body.itemCategoryId ?? null;
    const businessUnitId = body.businessUnitId ?? null;
    if (reasonCodeId && purpose !== 'MISC_IN' && purpose !== 'MISC_OUT') {
      throw new BadRequestException({
        code: 'REASON_NOT_APPLICABLE',
        message: 'Kode alasan hanya dipakai transaksi masuk dan keluar lain-lain',
      });
    }
    if (JOB_PURPOSES.includes(purpose) && itemCategoryId) {
      throw new BadRequestException({
        code: 'CATEGORY_NOT_APPLICABLE',
        message: 'Akun biaya Job satu per BU, tanpa kategori item',
      });
    }
    const data = { purpose, reasonCodeId, itemCategoryId, businessUnitId, accountId };
    return this.db.run(ctx, async (tx) => {
      await this.records.requireActive(tx, 'account', accountId);
      if (reasonCodeId) await this.records.requireActive(tx, 'reason_code', reasonCodeId);
      if (itemCategoryId) await this.records.requireActive(tx, 'item_category', itemCategoryId);
      if (businessUnitId) await this.records.requireActive(tx, 'business_unit', businessUnitId);
      const [created] = await this.rules.guardInventory(tx, () =>
        tx.postingRule.createManyAndReturn({
          data: { ...data, organizationId: ctx.organizationId },
          select: { id: true },
          skipDuplicates: true,
        }),
      );
      if (!created) {
        throw new ConflictException({
          code: 'POSTING_RULE_EXISTS',
          message: 'Aturan untuk kombinasi ini sudah ada. Ubah akunnya, atau aktifkan lagi.',
        });
      }
      await this.records.record(tx, ctx, 'posting_rule', 'created', created.id, data);
    });
  }

  @UpdateMaster('PostingRule', MANAGE)
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, accountId }: UpdatePostingRuleDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'posting_rule', id, version);
      await this.records.requireActive(tx, 'account', accountId);
      await this.rules.guardInventory(tx, () =>
        this.records.update(tx, ctx, 'posting_rule', id, { accountId }, (data) =>
          tx.postingRule.update({ where: { id }, data }),
        ),
      );
    });
  }

  @SetMasterActive('PostingRule', MANAGE)
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'posting_rule', id, version);
      if (active) {
        const { accountId } = await tx.postingRule.findUniqueOrThrow({ where: { id } });
        await this.records.requireActive(tx, 'account', accountId);
      }
      await this.rules.guardInventory(tx, () =>
        this.records.setActive(tx, ctx, 'posting_rule', id, active),
      );
    });
  }
}
