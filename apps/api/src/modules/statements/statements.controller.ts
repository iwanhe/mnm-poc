import {
  Controller,
  Get,
  Inject,
  Param,
  ParseEnumPipe,
  Query,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { Actor, RequirePermission } from '../../platform/auth/auth.decorators.js';
import type { ActorContext } from '../../platform/db/actor-context.js';
import { DbService } from '../../platform/db/db.service.js';
import { ReadEndpoint } from '../../platform/http/endpoints.js';
import { ErrorDto } from '../../platform/http/error.dto.js';
import {
  LedgerDto,
  LedgerQuery,
  STATEMENT_KEYS,
  StatementDto,
  type StatementKey,
  StatementQuery,
} from './statements.dto.js';
import { Statements } from './statements.service.js';

const READ = 'finance.read';
const KeyParam = () => ApiParam({ name: 'key', enum: STATEMENT_KEYS, enumName: 'StatementKey' });
const keyPipe = new ParseEnumPipe(
  Object.fromEntries(STATEMENT_KEYS.map((key) => [key, key])) as Record<string, StatementKey>,
);

@ApiTags('finance')
@Controller()
export class StatementsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(Statements) private readonly statements: Statements,
  ) {}

  @ReadEndpoint('financial-statements/:key', {
    operationId: 'getFinancialStatement',
    summary: 'Neraca saldo, laba rugi, neraca, atau arus kas di BU yang boleh dibaca user',
    permission: READ,
    type: StatementDto,
  })
  @KeyParam()
  statement(
    @Actor() ctx: ActorContext,
    @Param('key', keyPipe) key: StatementKey,
    @Query() query: StatementQuery,
  ): Promise<StatementDto> {
    return this.db.run(ctx, (tx) => this.statements.statement(tx, ctx, key, query));
  }

  @Get('financial-statements/:key/export')
  @RequirePermission(READ)
  @ApiOperation({
    operationId: 'exportFinancialStatement',
    summary: 'Unduh laporan keuangan sebagai CSV',
  })
  @KeyParam()
  @ApiProduces('text/csv')
  @ApiOkResponse({ schema: { type: 'string' } })
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiForbiddenResponse({ type: ErrorDto })
  async export(
    @Actor() ctx: ActorContext,
    @Param('key', keyPipe) key: StatementKey,
    @Query() query: StatementQuery,
  ): Promise<StreamableFile> {
    const { filename, content } = await this.db.run(ctx, (tx) =>
      this.statements.export(tx, ctx, key, query),
    );
    return new StreamableFile(Buffer.from(content), {
      type: 'text/csv; charset=utf-8',
      disposition: `attachment; filename="${filename}"`,
    });
  }

  @ReadEndpoint('general-ledger', {
    operationId: 'getGeneralLedger',
    summary: 'Mutasi satu akun, sampai ke jurnalnya',
    permission: READ,
    type: LedgerDto,
  })
  ledger(@Actor() ctx: ActorContext, @Query() query: LedgerQuery): Promise<LedgerDto> {
    return this.db.run(ctx, (tx) => this.statements.ledger(tx, ctx, query));
  }
}
