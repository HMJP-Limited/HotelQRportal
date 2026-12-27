import { AllowTask } from '../staff/tasks.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  AnalyticsRangeSchema,
  CreateStaffShiftSchema,
  ScheduleRangeSchema,
  UpdateStaffShiftSchema,
} from '@hotelqr/contracts';
import type {
  AnalyticsRange,
  CreateStaffShift,
  ScheduleRange,
  UpdateStaffShift,
} from '@hotelqr/contracts';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { ManagerService } from './manager.service.js';
import { AuthService } from '../auth/auth.service.js';

@Controller('api/v1/staff')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ManagerController {
  constructor(
    private readonly managerService: ManagerService,
    private readonly authService: AuthService,
  ) {}

  @Post('orders/:id/manager-action')
  @Roles('manager', 'property_admin', 'group_admin')
  requestAction(
    @Param('id') orderId: string,
    @Body() body: { action: 'refund' | 'void' | 'comp'; reason: string; amountMinor?: number },
    @Headers('idempotency-key') idempotencyKey: string,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.managerService.requestAction(
      orderId,
      body,
      idempotencyKey,
      user,
      this.authService.verifyStepUp(stepUpToken, user.id),
    );
  }

  @Get('property/:id/manager-actions')
  @AllowTask('manager.review')
  @Roles('manager', 'property_admin', 'group_admin')
  listActions(@Param('id') propertyId: string, @Query('status') status?: string) {
    return this.managerService.listActions(propertyId, status);
  }

  @Post('manager-actions/:id/approve')
  @Roles('property_admin', 'group_admin')
  approve(
    @Param('id') requestId: string,
    @Body() body: { reason?: string },
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.managerService.approve(
      requestId,
      body.reason,
      user,
      this.authService.verifyStepUp(stepUpToken, user.id),
    );
  }

  @Post('manager-actions/:id/reject')
  @Roles('property_admin', 'group_admin')
  reject(
    @Param('id') requestId: string,
    @Body() body: { reason: string },
    @CurrentUser() user: StaffUserData,
  ) {
    return this.managerService.reject(requestId, body.reason, user);
  }

  @Get('property/:id/live')
  @AllowTask('manager.review')
  @Roles('manager', 'property_admin', 'group_admin')
  getLiveBoard(@Param('id') propertyId: string, @CurrentUser() actor: StaffUserData) {
    return this.managerService.getLiveBoard(propertyId, actor);
  }

  @Get('outlet/:id/shift-report')
  @AllowTask('manager.review')
  @Roles('manager', 'property_admin', 'group_admin')
  getShiftReport(@Param('id') outletId: string, @Query('date') date?: string) {
    return this.managerService.getShiftReport(outletId, date);
  }

  @Get('property/:id/staff-directory')
  @Roles('manager', 'property_admin', 'group_admin')
  listPropertyStaff(@Param('id') propertyId: string) {
    return this.managerService.listPropertyStaff(propertyId);
  }

  @Get('property/:id/shifts')
  @AllowTask('manager.review')
  @Roles('manager', 'property_admin', 'group_admin')
  listShifts(
    @Param('id') propertyId: string,
    @Query(new ZodValidationPipe(ScheduleRangeSchema)) range: ScheduleRange,
  ) {
    return this.managerService.listShifts(propertyId, range.from, range.to);
  }

  @Post('property/:id/shifts')
  @Roles('manager', 'property_admin', 'group_admin')
  createShift(
    @Param('id') propertyId: string,
    @Body(new ZodValidationPipe(CreateStaffShiftSchema)) body: CreateStaffShift,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.managerService.createShift(propertyId, body, user);
  }

  @Put('shifts/:id')
  @Roles('manager', 'property_admin', 'group_admin')
  updateShift(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateStaffShiftSchema)) body: UpdateStaffShift,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.managerService.updateShift(id, body, user);
  }

  @Delete('shifts/:id')
  @Roles('manager', 'property_admin', 'group_admin')
  cancelShift(@Param('id') id: string, @CurrentUser() user: StaffUserData) {
    return this.managerService.cancelShift(id, user);
  }

  @Get('property/:id/analytics')
  @AllowTask('manager.review')
  @Roles('manager', 'property_admin', 'group_admin')
  getAnalytics(
    @Param('id') propertyId: string,
    @Query(new ZodValidationPipe(AnalyticsRangeSchema)) range: AnalyticsRange,
  ) {
    return this.managerService.getAnalytics(propertyId, range);
  }
}
