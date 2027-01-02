import { AllowTask } from './tasks.js';
import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  ParseUUIDPipe,
  Query,
  Header,
  UseGuards,
} from '@nestjs/common';
import { StaffService } from './staff.service.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser } from '../common/decorators/request.decorators.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { DaypartOverrideInputSchema } from '@hotelqr/contracts';
import { DeliveryExceptionInputSchema } from '@hotelqr/contracts';
import { ConfirmDeliveryProofSchema, CreateDeliveryProofUploadSchema } from '@hotelqr/contracts';
import type {
  ConfirmDeliveryProof,
  CreateDeliveryProofUpload,
  DaypartOverrideInput,
  DeliveryExceptionInput,
} from '@hotelqr/contracts';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { DeliveryProofService } from './delivery-proof.service.js';

@Controller('api/v1/staff')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StaffController {
  constructor(
    private readonly staffService: StaffService,
    private readonly deliveryProof: DeliveryProofService,
  ) {}

  @Get('workspace-theme')
  @Header('Cache-Control', 'private, no-store')
  workspaceTheme(@CurrentUser() user: StaffUserData) {
    return this.staffService.workspaceTheme(user);
  }

  @Patch('workspace-theme')
  @Header('Cache-Control', 'private, no-store')
  changeWorkspaceTheme(
    @CurrentUser() user: StaffUserData,
    @Body() body: { theme?: unknown; propertyId?: string },
  ) {
    if (
      !body ||
      Object.keys(body).some((k) => k !== 'theme' && k !== 'propertyId') ||
      (body.propertyId !== undefined && typeof body.propertyId !== 'string') ||
      (body.theme !== 'accounts' && body.theme !== 'stores')
    )
      throw new BadRequestException('Choose a workspace theme.');
    return this.staffService.workspaceTheme(user, body.theme, body.propertyId);
  }

  @Get('my-access')
  @Header('Cache-Control', 'private, no-store')
  myAccess(@CurrentUser() user: StaffUserData, @Query() query: Record<string, unknown>) {
    if (Object.keys(query).length) throw new BadRequestException('My access accepts no filters.');
    return this.staffService.myAccess(user);
  }

  @Get('my-page-access')
  @Header('Cache-Control', 'private, no-store')
  myPageAccess(@CurrentUser() user: StaffUserData) {
    return this.staffService.myPageAccess(user);
  }

  @Get('page-access/:propertyId')
  @Roles('group_admin')
  @Header('Cache-Control', 'private, no-store')
  pageAccess(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Query('view') view?: string,
    @Query('path') path?: string,
  ) {
    return this.staffService.pageAccess(user, propertyId, view, path);
  }

  @Get('hotel-information/:propertyId')
  hotelInformation(@CurrentUser() user: StaffUserData, @Param('propertyId') propertyId: string) {
    return this.staffService.hotelInformation(user, propertyId);
  }

  @Get('outlets')
  getAccessibleOutlets(@CurrentUser() user: StaffUserData) {
    return this.staffService.getAccessibleOutlets(user.id);
  }

  @Get('outlet/:id/waiter-board')
  @Roles('waiter', 'manager', 'property_admin')
  getWaiterBoard(@Param('id') outletId: string, @CurrentUser() actor: StaffUserData) {
    return this.staffService.getWaiterBoard(outletId, actor);
  }

  // ─── Kitchen KDS ───

  @Get('outlet/:id/kitchen-operations')
  @AllowTask('kitchen.read', 'kitchen.items', 'kitchen.advance', 'kitchen.availability')
  @Roles('kitchen', 'bar', 'manager', 'property_admin', 'group_admin')
  @Header('Cache-Control', 'private, no-store')
  operations(
    @Param('id') id: string,
    @CurrentUser() actor: StaffUserData,
    @Query() query: unknown,
  ) {
    return this.staffService.kitchenOps(id, actor, query);
  }
  @Post('outlet/:id/kitchen-operations')
  @Roles('kitchen', 'bar', 'manager', 'property_admin', 'group_admin')
  recordOperation(
    @Param('id') id: string,
    @CurrentUser() actor: StaffUserData,
    @Body() input: unknown,
  ) {
    return this.staffService.kitchenOps(id, actor, input, true);
  }
  @Get('outlet/:id/kds-daily')
  @AllowTask('kitchen.read', 'kitchen.items', 'kitchen.advance', 'kitchen.availability')
  @Roles('kitchen', 'bar', 'manager', 'property_admin')
  @Header('Cache-Control', 'private, no-store')
  dailyKitchen(
    @Param('id') id: string,
    @CurrentUser() actor: StaffUserData,
    @Query() query: unknown,
  ) {
    return this.staffService.dailyKitchen(id, actor, query);
  }

  @Get('outlet/:id/kds-executive')
  @AllowTask('kitchen.read', 'kitchen.items', 'kitchen.advance', 'kitchen.availability')
  @Roles('kitchen', 'bar', 'manager', 'property_admin')
  kitchenRequests(@Param('id') outletId: string, @CurrentUser() user: StaffUserData) {
    return this.staffService.kitchenRequests(outletId, user);
  }

  @Get('outlet/:id/kds-printing')
  @Roles('kitchen', 'manager', 'property_admin')
  kitchenPrinting(@Param('id') outletId: string, @CurrentUser() user: StaffUserData) {
    return this.staffService.kitchenPrinting(outletId, user);
  }
  @Get('outlet/:id/kitchens')
  @AllowTask('kitchen.read', 'kitchen.items', 'kitchen.advance', 'kitchen.availability')
  @Roles('kitchen', 'bar', 'manager', 'property_admin')
  kitchens(@Param('id') outletId: string, @CurrentUser() user: StaffUserData) {
    return this.staffService.kitchens(outletId, user);
  }

  @Get('outlet/:id/kds')
  @AllowTask('kitchen.read', 'kitchen.items', 'kitchen.advance', 'kitchen.availability')
  @Roles('kitchen', 'bar', 'manager', 'property_admin')
  getKds(
    @Param('id') outletId: string,
    @CurrentUser() user: StaffUserData,
    @Query('routed') routed?: string,
  ) {
    return this.staffService.getKdsTickets(outletId, user, routed === '1');
  }

  @Patch('outlet/:id/daypart-override')
  @Roles('kitchen', 'manager', 'property_admin')
  setDaypartOverride(
    @Param('id') outletId: string,
    @Body(new ZodValidationPipe(DaypartOverrideInputSchema)) body: DaypartOverrideInput,
  ) {
    return this.staffService.setDaypartOverride(outletId, body.daypart, body.expiresAt);
  }

  @Delete('outlet/:id/daypart-override')
  @Roles('kitchen', 'manager', 'property_admin')
  clearDaypartOverride(@Param('id') outletId: string) {
    return this.staffService.clearDaypartOverride(outletId);
  }

  @Post('orders/:id/accept')
  @AllowTask('kitchen.advance')
  @Roles('kitchen', 'manager')
  async acceptOrder(@Param('id') id: string, @CurrentUser() user: StaffUserData) {
    await this.staffService.assertWholeTicket(id, user);
    return this.staffService.acceptOrder(id, user.id);
  }

  @Post('orders/:id/reject')
  @Roles('kitchen', 'manager')
  async rejectOrder(
    @Param('id') id: string,
    @CurrentUser() user: StaffUserData,
    @Body() body: { reason: string },
  ) {
    await this.staffService.assertWholeTicket(id, user);
    await this.staffService.checkTransaction(user, id, body.reason);
    return this.staffService.rejectOrder(id, user.id, body.reason);
  }

  @Patch('orders/:id/status')
  @AllowTask('kitchen.advance')
  @Roles('kitchen', 'manager')
  async advanceStatus(
    @Param('id') id: string,
    @CurrentUser() user: StaffUserData,
    @Body() body: { status: string; items?: Array<{ id: string; status: string }> },
  ) {
    await this.staffService.assertWholeTicket(id, user);
    return this.staffService.advanceStatus(id, body.status, user.id, body.items);
  }

  @Patch('orders/:id/items/:itemId/status')
  @AllowTask('kitchen.items')
  @Roles('kitchen', 'bar', 'manager')
  updateItemStatus(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @CurrentUser() user: StaffUserData,
    @Body() body: { status: string },
  ) {
    return this.staffService.updateItemStatus(id, itemId, body.status, user);
  }

  @Post('outlet-menu/:id/86')
  @AllowTask('kitchen.availability')
  @Roles('kitchen', 'bar', 'manager')
  mark86(
    @Param('id') id: string,
    @CurrentUser() user: StaffUserData,
    @Body() body: { reason: string; expiresAt?: string },
  ) {
    return this.staffService.mark86(id, body.reason, user, body.expiresAt);
  }

  @Delete('outlet-menu/:id/86')
  @AllowTask('kitchen.availability')
  @Roles('kitchen', 'bar', 'manager')
  unmark86(@Param('id') id: string, @CurrentUser() user: StaffUserData) {
    return this.staffService.unmark86(id, user);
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
  @AllowTask('runner.read', 'runner.deliver')
  @Roles('runner', 'waiter', 'manager')
  getReadyQueue(@Param('id') outletId: string, @CurrentUser() user: StaffUserData) {
    return this.staffService.getReadyQueue(outletId, user.id);
  }

  @Get('outlet/:id/replacement-items')
  @Roles('runner', 'manager', 'property_admin', 'group_admin')
  getReplacementItems(@Param('id') outletId: string) {
    return this.staffService.getReplacementItems(outletId);
  }

  @Post('orders/:id/claim')
  @AllowTask('runner.deliver')
  @Roles('runner', 'waiter', 'manager')
  claimOrder(@Param('id') id: string, @CurrentUser() user: StaffUserData) {
    return this.staffService.claimOrder(id, user.id);
  }

  @Post('orders/:id/out')
  @AllowTask('runner.deliver')
  @Roles('runner', 'waiter', 'manager')
  markOut(@Param('id') id: string, @CurrentUser() user: StaffUserData) {
    return this.staffService.markOutForDelivery(id, user.id);
  }

  @Post('orders/:id/delivered')
  @AllowTask('runner.deliver')
  @Roles('runner', 'waiter', 'manager')
  markDelivered(@Param('id') id: string, @CurrentUser() user: StaffUserData) {
    return this.staffService.markDelivered(id, user.id);
  }

  @Post('orders/:id/delivery-proof/upload')
  @Roles('runner', 'manager', 'property_admin', 'group_admin')
  createDeliveryProofUpload(
    @Param('id') id: string,
    @CurrentUser() user: StaffUserData,
    @Body(new ZodValidationPipe(CreateDeliveryProofUploadSchema)) body: CreateDeliveryProofUpload,
  ) {
    return this.deliveryProof.createUpload(id, body, user.id, this.canOverrideClaim(user));
  }

  @Post('orders/:id/delivery-proof/confirm')
  @Roles('runner', 'manager', 'property_admin', 'group_admin')
  confirmDeliveryProof(
    @Param('id') id: string,
    @CurrentUser() user: StaffUserData,
    @Body(new ZodValidationPipe(ConfirmDeliveryProofSchema)) body: ConfirmDeliveryProof,
  ) {
    return this.deliveryProof.confirm(id, body.proofId, user.id, this.canOverrideClaim(user));
  }

  @Post('orders/:id/partial-void')
  @Roles('runner', 'manager', 'property_admin', 'group_admin')
  async partialVoid(
    @Param('id') id: string,
    @CurrentUser() user: StaffUserData,
    @Body() body: { itemIds: string[]; reason: string },
  ) {
    await this.staffService.checkTransaction(user, id, body.reason, body.itemIds);
    return this.staffService.partialVoid(
      id,
      body.itemIds,
      body.reason,
      user.id,
      user.roles.some((role) => ['manager', 'property_admin', 'group_admin'].includes(role.role)),
    );
  }

  @Post('orders/:id/delivery-exception')
  @Roles('runner', 'manager', 'property_admin', 'group_admin')
  async markDeliveryException(
    @Param('id') id: string,
    @CurrentUser() user: StaffUserData,
    @Body(new ZodValidationPipe(DeliveryExceptionInputSchema)) body: DeliveryExceptionInput,
  ) {
    if (body.type === 'missing')
      await this.staffService.checkTransaction(user, id, body.reason, [body.itemId]);
    return this.staffService.markDeliveryException(
      id,
      body,
      user.id,
      user.roles.some((role) => ['manager', 'property_admin', 'group_admin'].includes(role.role)),
    );
  }

  private canOverrideClaim(user: StaffUserData) {
    return user.roles.some((role) =>
      ['manager', 'property_admin', 'group_admin'].includes(role.role),
    );
  }
}
