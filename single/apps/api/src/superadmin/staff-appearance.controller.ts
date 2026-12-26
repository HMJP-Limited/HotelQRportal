import {
  Body,
  Controller,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Get,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  DeskPolicySchema,
  type DeskPolicy,
  UpdateStaffAppearanceSchema,
  type StaffAppearance,
} from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { StaffAppearanceService } from './staff-appearance.service.js';

@Controller('api/v1/staff/appearance')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StaffAppearanceController {
  constructor(private readonly appearance: StaffAppearanceService) {}

  @Get('policy/:id')
  @Header('Cache-Control', 'private, no-store')
  policy(@CurrentUser() actor: StaffUserData, @Param('id', ParseUUIDPipe) id: string) {
    return this.appearance.currentPolicy(actor, id);
  }

  @Post('policy/:id')
  @Roles('group_admin')
  savePolicy(
    @CurrentUser() actor: StaffUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(DeskPolicySchema)) policy: DeskPolicy,
  ) {
    return this.appearance.policy(actor, id, policy);
  }

  @Get()
  read(@CurrentUser() actor: StaffUserData) {
    return this.appearance.read(actor);
  }

  @Put()
  @Roles('group_admin')
  update(
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(UpdateStaffAppearanceSchema)) body: StaffAppearance,
  ) {
    return this.appearance.update(actor, body);
  }
}
