import { Controller, Post, Get, Param, Body, UseGuards, Req } from '@nestjs/common';
import { ManagerService } from './manager.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';

@Controller('staff')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ManagerController {
  constructor(private readonly managerService: ManagerService) {}

  @Post('orders/:id/refund')
  @Roles('manager', 'property_admin', 'group_admin')
  async refundOrder(
    @Param('id') orderId: string,
    @Body() body: { reason: string },
    @Req() req: any,
  ) {
    const user = req.user as any;
    return this.managerService.refundOrder(orderId, body.reason, user.id, user.propertyId);
  }

  @Get('property/:id/live')
  @Roles('manager', 'property_admin', 'group_admin')
  async getLiveBoard(@Param('id') propertyId: string) {
    return this.managerService.getLiveBoard(propertyId);
  }

  @Get('outlet/:id/shift-report')
  @Roles('manager', 'property_admin', 'group_admin')
  async getShiftReport(@Param('id') outletId: string) {
    return this.managerService.getShiftReport(outletId);
  }
}
