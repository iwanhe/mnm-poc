import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Actor, RequirePermission } from '../auth/auth.decorators.js';
import type { ActorContext } from '../db/actor-context.js';
import { DbService } from '../db/db.service.js';
import { ErrorDto } from '../http/error.dto.js';
import { ApprovalService } from './approval.service.js';
import {
  ApproveDto,
  CandidateDto,
  CreateDelegationDto,
  DelegationDto,
  InboxItemDto,
  RejectDto,
} from './approvals.dto.js';
import { DelegationService } from './delegation.service.js';

@ApiTags('approvals')
@Controller('approvals')
@RequirePermission('approval.decide')
@ApiForbiddenResponse({ type: ErrorDto })
export class ApprovalsController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(DelegationService) private readonly delegations: DelegationService,
  ) {}

  @Get('inbox')
  @ApiOperation({ operationId: 'getApprovalInbox', summary: 'Yang bisa diputuskan user ini' })
  @ApiOkResponse({ type: [InboxItemDto] })
  inbox(@Actor() ctx: ActorContext): Promise<InboxItemDto[]> {
    return this.db.run(ctx, (tx) => this.approvals.inbox(tx, ctx));
  }

  @Post('steps/:id/approve')
  @HttpCode(204)
  @ApiOperation({ operationId: 'approveStep', summary: 'Setujui' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ErrorDto })
  @ApiConflictResponse({ type: ErrorDto })
  approve(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ApproveDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.approvals.approve(tx, ctx, id, body.note));
  }

  @Post('steps/:id/reject')
  @HttpCode(204)
  @ApiOperation({ operationId: 'rejectStep', summary: 'Tolak, dengan alasan' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ type: ErrorDto })
  @ApiConflictResponse({ type: ErrorDto })
  reject(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RejectDto,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.approvals.reject(tx, ctx, id, body.reason));
  }

  @Get('delegations')
  @ApiOperation({
    operationId: 'listDelegations',
    summary: 'Pengganti yang berlaku atau akan datang',
  })
  @ApiOkResponse({ type: [DelegationDto] })
  listDelegations(@Actor() ctx: ActorContext): Promise<DelegationDto[]> {
    return this.db.run(ctx, (tx) => this.delegations.list(tx, ctx));
  }

  @Get('delegations/candidates')
  @ApiOperation({
    operationId: 'listDelegateCandidates',
    summary: 'User dengan role dan BU yang sama',
  })
  @ApiOkResponse({ type: [CandidateDto] })
  candidates(@Actor() ctx: ActorContext): Promise<CandidateDto[]> {
    return this.db.run(ctx, (tx) => this.delegations.candidates(tx, ctx));
  }

  @Post('delegations')
  @HttpCode(204)
  @ApiOperation({ operationId: 'createDelegation', summary: 'Tunjuk pengganti' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiConflictResponse({ type: ErrorDto })
  createDelegation(@Actor() ctx: ActorContext, @Body() body: CreateDelegationDto): Promise<void> {
    return this.db.run(ctx, (tx) => this.delegations.create(tx, ctx, body));
  }

  @Post('delegations/:id/revoke')
  @HttpCode(204)
  @ApiOperation({ operationId: 'revokeDelegation', summary: 'Batalkan penunjukan pengganti' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ErrorDto })
  revokeDelegation(
    @Actor() ctx: ActorContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.db.run(ctx, (tx) => this.delegations.revoke(tx, ctx, id));
  }
}
