import { Body, Controller, Get, Headers, Param, Post, Query, UseGuards } from '@nestjs/common';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ManagerService } from './manager.service.js';

@Controller('api/v1/staff')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ManagerController {
  constructor(private readonly managerService: ManagerService) {}

  @Post('orders/:id/manager-action')
  @Roles('manager', 'property_admin', 'group_admin')
  requestAction(
    @Param('id') orderId: string,
    @Body() body: { action: 'refund' | 'void' | 'comp'; reason: string; amountMinor?: number },
    @Headers('idempotency-key') idempotencyKey: string,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.managerService.requestAction(orderId, body, idempotencyKey, user);
  }

  @Get('property/:id/manager-actions')
  @Roles('manager', 'property_admin', 'group_admin')
  listActions(@Param('id') propertyId: string, @Query('status') status?: string) {
    return this.managerService.listActions(propertyId, status);
  }

  @Post('manager-actions/:id/approve')
  @Roles('property_admin', 'group_admin')
  approve(
    @Param('id') requestId: string,
    @Body() body: { reason?: string },
    @CurrentUser() user: StaffUserData,
  ) {
    return this.managerService.approve(requestId, body.reason, user);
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
  @Roles('manager', 'property_admin', 'group_admin')
  getLiveBoard(@Param('id') propertyId: string) {
    return this.managerService.getLiveBoard(propertyId);
  }

  @Get('outlet/:id/shift-report')
  @Roles('manager', 'property_admin', 'group_admin')
  getShiftReport(@Param('id') outletId: string, @Query('date') date?: string) {
    return this.managerService.getShiftReport(outletId, date);
  }
}
