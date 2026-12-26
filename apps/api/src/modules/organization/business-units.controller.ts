import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Actor, RequirePermission } from '../../platform/auth/auth.decorators.js';
import { readableBusinessUnits } from '../../platform/auth/bu-access.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';

export class BusinessUnitDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;
}

@ApiTags('organization')
@Controller('business-units')
export class BusinessUnitsController {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  @Get()
  @RequirePermission('master-data.read')
  @ApiOperation({ operationId: 'listBusinessUnits', summary: 'BU yang boleh dibaca user ini' })
  @ApiOkResponse({ type: [BusinessUnitDto] })
  list(@Actor() ctx: ActorContext): Promise<BusinessUnitDto[]> {
    return this.db.run(ctx, (tx) =>
      tx.businessUnit.findMany({
        where: { active: true, id: readableBusinessUnits(ctx) },
        select: { id: true, code: true, name: true },
        orderBy: { code: 'asc' },
      }),
    );
  }
}
