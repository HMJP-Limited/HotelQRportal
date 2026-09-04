import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { WarehouseExportQuerySchema } from '@hotelqr/contracts';
import type { WarehouseExportQuery } from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { WarehouseService } from './warehouse.service.js';

@Controller('api/v1/admin/properties/:id/warehouse-export')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('property_admin', 'group_admin')
export class WarehouseController {
  constructor(private readonly warehouse: WarehouseService) {}

  @Get()
  export(
    @Param('id') propertyId: string,
    @Query(new ZodValidationPipe(WarehouseExportQuerySchema)) query: WarehouseExportQuery,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.warehouse.export(propertyId, query, actor);
  }
}
