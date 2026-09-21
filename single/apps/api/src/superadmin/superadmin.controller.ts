import { Controller, Get, UseGuards } from '@nestjs/common';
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
  overview(@CurrentUser() user: StaffUserData) {
    return this.superAdmin.overview(user);
  }
}
