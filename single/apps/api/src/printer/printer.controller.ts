import { Controller, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { PrinterService } from './printer.service.js';

@Controller('api/v1/staff/orders')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PrinterController {
  constructor(private readonly printers: PrinterService) {}

  @Post(':id/print/retry')
  @Roles('kitchen', 'manager', 'property_admin', 'group_admin')
  retry(@Param('id') orderId: string, @CurrentUser() actor: StaffUserData) {
    return this.printers.retry(orderId, actor.id);
  }
}
