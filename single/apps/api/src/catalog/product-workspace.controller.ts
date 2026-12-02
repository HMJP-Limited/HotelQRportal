import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply } from 'fastify';
import { ProductWorkspaceUpdateSchema, type ProductWorkspaceUpdate } from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { ProductWorkspaceService } from './product-workspace.service.js';

@Controller('api/v1/admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('property_admin', 'group_admin')
export class ProductWorkspaceController {
  constructor(private readonly workspace: ProductWorkspaceService) {}

  @Put('product-workspace')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  update(
    @Body(new ZodValidationPipe(ProductWorkspaceUpdateSchema)) input: ProductWorkspaceUpdate,
    @CurrentUser() actor: StaffUserData,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    reply.header('Cache-Control', 'private, no-store');
    return this.workspace.update(input, actor);
  }

  @Get('menu-items/:id/history')
  history(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    reply.header('Cache-Control', 'private, no-store');
    return this.workspace.history(id, actor);
  }
}
