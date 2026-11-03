import { Body, Controller, Get, Header, Put, UseGuards } from '@nestjs/common';
import { UpdateStaffAuthAppearanceSchema, type StaffAuthAppearance } from '@hotelqr/contracts';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { RolesGuard } from './guards/roles.guard.js';
import { Roles } from './roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { StaffAuthThemeService } from './staff-auth-theme.service.js';

@Controller('api/v1/staff/auth-appearance')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class StaffAuthThemeController {
  constructor(private readonly themes: StaffAuthThemeService) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  read(@CurrentUser() actor: StaffUserData) {
    return this.themes.read(actor);
  }
  @Put()
  update(
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(UpdateStaffAuthAppearanceSchema)) body: StaffAuthAppearance,
  ) {
    return this.themes.update(actor, body);
  }
}
