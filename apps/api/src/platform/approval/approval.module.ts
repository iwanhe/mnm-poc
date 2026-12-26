import { Global, Module } from '@nestjs/common';
import { ApprovalService } from './approval.service.js';
import { ApprovalsController } from './approvals.controller.js';
import { DelegationService } from './delegation.service.js';

@Global()
@Module({
  controllers: [ApprovalsController],
  providers: [ApprovalService, DelegationService],
  exports: [ApprovalService],
})
export class ApprovalModule {}
