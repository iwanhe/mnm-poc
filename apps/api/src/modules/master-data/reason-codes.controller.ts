import {
  BadRequestException,
  Body,
  Controller,
  Inject,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Actor } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { MasterQuery } from '../../platform/http/fields.js';
import { CreateMaster, ListMaster, SetMasterActive, UpdateMaster } from './master-endpoints.js';
import { MasterRecords, matching, pageOf } from './master-records.service.js';
import { SetActiveDto } from './organization.dto.js';
import {
  CreateReasonCodeDto,
  ReasonCodePageDto,
  UpdateReasonCodeDto,
  type ReasonDirection,
} from './reference.dto.js';

@ApiTags('master-data')
@Controller('reason-codes')
export class ReasonCodesController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(MasterRecords) private readonly records: MasterRecords,
  ) {}

  @ListMaster('ReasonCode', ReasonCodePageDto)
  list(@Actor() ctx: ActorContext, @Query() query: MasterQuery): Promise<ReasonCodePageDto> {
    const where = matching(query);
    return this.db.run(ctx, async (tx) => {
      const rows = await tx.reasonCode.findMany({
        where,
        select: {
          id: true,
          code: true,
          name: true,
          active: true,
          version: true,
          direction: true,
          zeroValue: true,
          customerOwned: true,
        },
        ...pageOf(query),
      });
      return {
        items: rows.map((row) => ({ ...row, direction: row.direction as ReasonDirection })),
        total: await tx.reasonCode.count({ where }),
      };
    });
  }

  @CreateMaster('ReasonCode')
  create(@Actor() ctx: ActorContext, @Body() body: CreateReasonCodeDto): Promise<void> {
    assertOwnership(body);
    return this.db.run(ctx, async (tx) => {
      await this.records.create(tx, ctx, 'reason_code', { ...body }, (row) =>
        tx.reasonCode.createManyAndReturn({
          data: row,
          select: { id: true },
          skipDuplicates: true,
        }),
      );
    });
  }

  @UpdateMaster('ReasonCode')
  update(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, ...changes }: UpdateReasonCodeDto,
  ): Promise<void> {
    assertOwnership(changes);
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'reason_code', id, version);
      await this.records.update(tx, ctx, 'reason_code', id, { ...changes }, (data) =>
        tx.reasonCode.update({ where: { id }, data }),
      );
    });
  }

  @SetMasterActive('ReasonCode')
  setActive(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { version, active }: SetActiveDto,
  ): Promise<void> {
    return this.db.run(ctx, async (tx) => {
      await this.records.lock(tx, 'reason_code', id, version);
      await this.records.setActive(tx, ctx, 'reason_code', id, active);
    });
  }
}

function assertOwnership(reason: { customerOwned: boolean; zeroValue: boolean }): void {
  if (reason.customerOwned && !reason.zeroValue) {
    throw new BadRequestException({
      code: 'CUSTOMER_STOCK_HAS_VALUE',
      message: 'Stok milik customer harus bernilai nol, karena bukan aset perusahaan',
    });
  }
}
