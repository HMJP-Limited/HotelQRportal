import { Body, Controller, Get, Param, Put, UseGuards } from '@nestjs/common';
import {
  FirsProviderConfigInputSchema,
  PropertyIntegrationConfigSchema,
  type FirsProviderConfigInput,
  type PropertyIntegrationConfig,
} from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { IntegrationConfigService } from './integration-config.service.js';

@Controller('api/v1/admin/properties/:id/integrations')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin', 'property_admin')
export class IntegrationConfigController {
  constructor(private readonly integrations: IntegrationConfigService) {}

  @Get()
  get(@Param('id') propertyId: string) {
    return this.integrations.get(propertyId);
  }

  @Put()
  update(
    @Param('id') propertyId: string,
    @Body(new ZodValidationPipe(PropertyIntegrationConfigSchema)) body: PropertyIntegrationConfig,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.integrations.update(propertyId, body, actor.id);
  }

  @Get('firs')
  getFirs(@Param('id') propertyId: string) {
    return this.integrations.getFirs(propertyId);
  }

  @Put('firs')
  updateFirs(
    @Param('id') propertyId: string,
    @Body(new ZodValidationPipe(FirsProviderConfigInputSchema)) body: FirsProviderConfigInput,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.integrations.updateFirs(propertyId, body, actor.id);
  }
}
