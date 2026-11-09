import {
  SystemFinanceQuerySchema,
  type SystemFinanceQuery,
  OperationsQuerySchema,
  type OperationsQuery,
  OverviewPeriodSchema,
  type OverviewPeriod,
} from '@hotelqr/contracts';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { SuperAdminService } from './superadmin.service.js';

@Controller('api/v1/superadmin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class SuperAdminController {
  constructor(private readonly superAdmin: SuperAdminService) {}

  @Get('overview')
  overview(
    @CurrentUser() user: StaffUserData,
    @Query('period', new ZodValidationPipe(OverviewPeriodSchema.default('24h')))
    period: OverviewPeriod,
  ) {
    return this.superAdmin.overview(user, period);
  }
  @Get('operations')
  operations(
    @CurrentUser() user: StaffUserData,
    @Query(new ZodValidationPipe(OperationsQuerySchema)) query: OperationsQuery,
  ) {
    return this.superAdmin.operations(user, query);
  }
  @Get('finance')
  finance(
    @CurrentUser() user: StaffUserData,
    @Query(new ZodValidationPipe(SystemFinanceQuerySchema)) query: SystemFinanceQuery,
  ) {
    return this.superAdmin.finance(user, query);
  }
}
