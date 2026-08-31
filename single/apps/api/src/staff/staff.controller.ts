import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { StaffService } from './staff.service.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser } from '../common/decorators/request.decorators.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';

@Controller('api/v1/staff')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StaffController {
  constructor(private readonly staffService: StaffService) {}

  @Get('outlets')
  getAccessibleOutlets(@CurrentUser() user: StaffUserData) {
    return this.staffService.getAccessibleOutlets(user.id);
  }

  // ─── Kitchen KDS ───

  @Get('outlet/:id/kds')
  @Roles('kitchen', 'manager', 'property_admin')
  getKds(@Param('id') outletId: string) {
    return this.staffService.getKdsTickets(outletId);
  }

  @Post('orders/:id/accept')
  @Roles('kitchen', 'manager')
  acceptOrder(@Param('id') id: string, @CurrentUser() user: StaffUserData) {
    return this.staffService.acceptOrder(id, user.id);
  }

  @Post('orders/:id/reject')
  @Roles('kitchen', 'manager')
  rejectOrder(
    @Param('id') id: string,
    @CurrentUser() user: StaffUserData,
    @Body() body: { reason: string },
  ) {
    return this.staffService.rejectOrder(id, user.id, body.reason);
  }

  @Patch('orders/:id/status')
  @Roles('kitchen', 'manager')
  advanceStatus(
    @Param('id') id: string,
    @CurrentUser() user: StaffUserData,
    @Body() body: { status: string; items?: Array<{ id: string; status: string }> },
  ) {
    return this.staffService.advanceStatus(id, body.status, user.id, body.items);
  }

  @Patch('orders/:id/items/:itemId/status')
  @Roles('kitchen', 'manager')
  updateItemStatus(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @CurrentUser() user: StaffUserData,
    @Body() body: { status: string },
  ) {
    return this.staffService.updateItemStatus(id, itemId, body.status, user.id);
  }

  @Post('outlet-menu/:id/86')
  @Roles('kitchen', 'manager')
  mark86(
    @Param('id') id: string,
    @CurrentUser() user: StaffUserData,
    @Body() body: { reason: string; expiresAt?: string },
  ) {
    return this.staffService.mark86(id, body.reason, user.id, body.expiresAt);
  }

  @Delete('outlet-menu/:id/86')
  @Roles('kitchen', 'manager')
  unmark86(@Param('id') id: string, @CurrentUser() user: StaffUserData) {
    return this.staffService.unmark86(id, user.id);
  }

  @Post('outlet/:id/pause')
  @Roles('manager', 'property_admin')
  pauseOutlet(
    @Param('id') id: string,
    @CurrentUser() user: StaffUserData,
    @Body() body: { reason: string },
  ) {
    return this.staffService.pauseOutlet(id, body.reason, user.id);
  }

  @Delete('outlet/:id/pause')
  @Roles('manager', 'property_admin')
  resumeOutlet(@Param('id') id: string, @CurrentUser() user: StaffUserData) {
    return this.staffService.resumeOutlet(id, user.id);
  }

  // ─── Runner ───

  @Get('outlet/:id/ready-queue')
  @Roles('runner', 'manager')
  getReadyQueue(@Param('id') outletId: string, @CurrentUser() user: StaffUserData) {
    return this.staffService.getReadyQueue(outletId, user.id);
  }

  @Post('orders/:id/claim')
  @Roles('runner', 'manager')
  claimOrder(@Param('id') id: string, @CurrentUser() user: StaffUserData) {
    return this.staffService.claimOrder(id, user.id);
  }

  @Post('orders/:id/out')
  @Roles('runner', 'manager')
  markOut(@Param('id') id: string, @CurrentUser() user: StaffUserData) {
    return this.staffService.markOutForDelivery(id, user.id);
  }

  @Post('orders/:id/delivered')
  @Roles('runner', 'manager')
  markDelivered(@Param('id') id: string, @CurrentUser() user: StaffUserData) {
    return this.staffService.markDelivered(id, user.id);
  }

  @Post('orders/:id/partial-void')
  @Roles('runner', 'manager')
  partialVoid(
    @Param('id') id: string,
    @CurrentUser() user: StaffUserData,
    @Body() body: { itemIds: string[]; reason: string },
  ) {
    return this.staffService.partialVoid(id, body.itemIds, body.reason, user.id);
  }

  // ─── Manager ───

  @Post('orders/:id/refund')
  @Roles('manager', 'group_admin')
  refundOrder(
    @Param('id') id: string,
    @CurrentUser() user: StaffUserData,
    @Body() body: { reason: string; amountMinor?: number },
  ) {
    return this.staffService.refundOrder(id, body.reason, user.id, body.amountMinor);
  }

  @Get('property/:id/live')
  @Roles('manager', 'property_admin', 'group_admin')
  getLiveOverview(@Param('id') propertyId: string) {
    return this.staffService.getLiveOverview(propertyId);
  }

  @Get('outlet/:id/shift-report')
  @Roles('manager', 'property_admin')
  getShiftReport(@Param('id') outletId: string, @Query('date') date?: string) {
    return this.staffService.getShiftReport(outletId, date);
  }
}
