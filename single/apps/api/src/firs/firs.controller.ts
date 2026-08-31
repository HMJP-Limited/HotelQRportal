import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import {
  FirsClearanceOverrideSchema,
  FirsRecordQuerySchema,
  type FirsClearanceOverride,
  type FirsRecordQuery,
} from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser } from '../common/decorators/request.decorators.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { FirsService } from './firs.service.js';

@Controller('api/v1/admin/firs')
@UseGuards(JwtAuthGuard, RolesGuard)
export class FirsController {
  constructor(private readonly firs: FirsService) {}

  @Get('records')
  @Roles('manager', 'property_admin', 'group_admin')
  records(@Query(new ZodValidationPipe(FirsRecordQuerySchema)) query: FirsRecordQuery) {
    return this.firs.queryRecords(query);
  }

  @Post('records/:id/retry')
  @Roles('manager', 'property_admin', 'group_admin')
  retry(@Param('id') id: string) {
    return this.firs.retryTransmission(id);
  }

  @Post('records/:id/clear-blocking')
  @Roles('manager', 'property_admin', 'group_admin')
  override(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(FirsClearanceOverrideSchema)) body: FirsClearanceOverride,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.firs.overrideClearance(id, body.reason, user);
  }
}
