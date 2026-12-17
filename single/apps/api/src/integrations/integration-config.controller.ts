import { AuthService } from '../auth/auth.service.js';
import { IntegrationKeys } from './integration-keys.js';
import {
  Headers,
  ForbiddenException,
  Body,
  Controller,
  Get,
  Param,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  IntegrationServiceSchema,
  IntegrationWriteSchema,
  type IntegrationService,
  type IntegrationWrite,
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
@Roles('group_admin')
export class IntegrationConfigController {
  constructor(
    private readonly integrations: IntegrationConfigService,
    private readonly auth: AuthService,
    private readonly keys: IntegrationKeys,
  ) {}

  private confirm(proof: string | undefined, actor: StaffUserData) {
    if (!this.auth.verifyStepUp(proof, actor.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Confirm integration changes with MFA.' },
      });
  }
  @Get('credentials/:service')
  status(
    @Param('id') id: string,
    @Param('service', new ZodValidationPipe(IntegrationServiceSchema)) service: IntegrationService,
  ) {
    return this.keys.status(id, service);
  }
  @Put('credentials/:service')
  save(
    @Param('id') id: string,
    @Param('service', new ZodValidationPipe(IntegrationServiceSchema)) service: IntegrationService,
    @Headers('x-step-up-token') proof: string | undefined,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(IntegrationWriteSchema)) input: IntegrationWrite,
  ) {
    this.confirm(proof, actor);
    return this.keys.save(id, service, input, actor.id);
  }

  @Get()
  get(@Param('id') propertyId: string) {
    return this.integrations.get(propertyId);
  }

  @Put()
  update(
    @Param('id') propertyId: string,
    @Body(new ZodValidationPipe(PropertyIntegrationConfigSchema)) body: PropertyIntegrationConfig,
    @CurrentUser() actor: StaffUserData,
    @Headers('x-step-up-token') proof: string | undefined,
  ) {
    this.confirm(proof, actor);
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
    @Headers('x-step-up-token') proof: string | undefined,
  ) {
    this.confirm(proof, actor);
    return this.integrations.updateFirs(propertyId, body, actor.id);
  }
}
