import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  BindOutletMenuItemSchema,
  AssignRoleSchema,
  AuditQuerySchema,
  CreateAdminUserSchema,
  CreateMenuItemSchema,
  CreateMenuItemTranslationSchema,
  CreateMenuRecommendationSchema,
  CreateModifierGroupSchema,
  CreateOutletSchema,
  CreatePropertySchema,
  CreatePromotionSchema,
  CreateRoomSchema,
  CreateTableSchema,
  CurrencyDisplayInputSchema,
  GenerateQrBatchSchema,
  RotateQrBatchSchema,
  UpdateMenuItemSchema,
  UpdateOutletMenuItemSchema,
  UpdateOutletSchema,
  UpdatePropertySchema,
  UpdatePromotionSchema,
  UpdateRoomSchema,
  UpdateTableSchema,
  UpdateAllergenPolicySchema,
  RetentionPolicySchema,
} from '@hotelqr/contracts';
import type {
  BindOutletMenuItem,
  AssignRole,
  AuditQuery,
  CreateAdminUser,
  CreateMenuItem,
  CreateMenuItemTranslation,
  CreateMenuRecommendation,
  CreateModifierGroup,
  CreateOutlet,
  CreateProperty,
  CreatePromotion,
  CreateRoom,
  CreateTable,
  CurrencyDisplayInput,
  GenerateQrBatch,
  RotateQrBatch,
  UpdateMenuItem,
  UpdateOutlet,
  UpdateOutletMenuItem,
  UpdateProperty,
  UpdatePromotion,
  UpdateRoom,
  UpdateTable,
  UpdateAllergenPolicy,
  RetentionPolicy,
} from '@hotelqr/contracts';
import {
  AdminPropertyService,
  AdminOutletService,
  AdminMenuItemService,
  AdminOutletMenuService,
  AdminUserService,
  AdminQrService,
  AdminPrivacyService,
  AdminLocationService,
} from './admin.services.js';
import { Roles } from '../auth/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { CurrentUser } from '../common/decorators/request.decorators.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { AuditService } from '../audit/audit.service.js';
import { RetentionPolicyService } from '../privacy/retention-policy.service.js';
import { FinancialArchiveService } from '../privacy/financial-archive.service.js';

@Controller('api/v1/admin')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AdminController {
  constructor(
    private readonly propertyService: AdminPropertyService,
    private readonly outletService: AdminOutletService,
    private readonly menuItemService: AdminMenuItemService,
    private readonly outletMenuService: AdminOutletMenuService,
    private readonly userService: AdminUserService,
    private readonly qrService: AdminQrService,
    private readonly adminPrivacyService: AdminPrivacyService,
    private readonly locationService: AdminLocationService,
    private readonly auditService: AuditService,
    private readonly retentionPolicy: RetentionPolicyService,
    private readonly financialArchives: FinancialArchiveService,
  ) {}

  // ─── Properties ───
  @Get('properties')
  @Roles('group_admin', 'property_admin')
  listProperties(@CurrentUser() user: StaffUserData) {
    return this.propertyService.list(user);
  }

  @Post('properties')
  @Roles('group_admin')
  createProperty(
    @Body(new ZodValidationPipe(CreatePropertySchema)) body: CreateProperty,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.propertyService.create(body, user);
  }

  @Get('properties/:id')
  @Roles('group_admin', 'property_admin')
  getProperty(@Param('id') id: string) {
    return this.propertyService.getById(id);
  }

  @Put('properties/:id')
  @Roles('group_admin', 'property_admin')
  updateProperty(
    @CurrentUser() user: StaffUserData,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdatePropertySchema)) body: UpdateProperty,
  ) {
    return this.propertyService.update(id, body, user.id);
  }

  @Put('properties/:id/currency-display')
  @Roles('group_admin', 'property_admin')
  updateCurrencyDisplay(
    @CurrentUser() user: StaffUserData,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(CurrencyDisplayInputSchema)) body: CurrencyDisplayInput,
  ) {
    return this.propertyService.updateCurrencyDisplay(id, body, user.id);
  }

  @Put('properties/:id/allergen-policy')
  @Roles('group_admin', 'property_admin')
  updateAllergenPolicy(
    @CurrentUser() user: StaffUserData,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateAllergenPolicySchema)) body: UpdateAllergenPolicy,
  ) {
    return this.propertyService.updateAllergenPolicy(id, body, user.id);
  }

  @Get('properties/:id/retention-policy')
  @Roles('group_admin', 'property_admin')
  getRetentionPolicy(@Param('id') id: string) {
    return this.retentionPolicy.get(id);
  }

  @Put('properties/:id/retention-policy')
  @Roles('group_admin', 'property_admin')
  updateRetentionPolicy(
    @CurrentUser() user: StaffUserData,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(RetentionPolicySchema)) body: RetentionPolicy,
  ) {
    return this.retentionPolicy.update(id, body, user.id);
  }

  @Get('properties/:id/financial-archives')
  @Roles('group_admin', 'property_admin')
  listFinancialArchives(@Param('id') id: string) {
    return this.financialArchives.list(id);
  }

  @Post('properties/:id/financial-archives/:year')
  @Roles('group_admin', 'property_admin')
  createFinancialArchive(
    @CurrentUser() user: StaffUserData,
    @Param('id') id: string,
    @Param('year') year: string,
  ) {
    return this.financialArchives.archiveYear(id, Number(year), user.id);
  }

  // ─── Outlets ───
  @Get('outlets')
  @Roles('group_admin', 'property_admin', 'manager')
  listOutlets(@Query('propertyId') propertyId: string) {
    return this.outletService.list(propertyId);
  }

  @Get('outlets/:id')
  @Roles('group_admin', 'property_admin', 'manager')
  getOutlet(@Param('id') id: string) {
    return this.outletService.getById(id);
  }

  @Post('outlets')
  @Roles('group_admin', 'property_admin')
  createOutlet(@Body(new ZodValidationPipe(CreateOutletSchema)) body: CreateOutlet) {
    return this.outletService.create(body);
  }

  @Put('outlets/:id')
  @Roles('group_admin', 'property_admin')
  updateOutlet(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateOutletSchema)) body: UpdateOutlet,
  ) {
    return this.outletService.update(id, body);
  }

  @Delete('outlets/:id')
  @Roles('group_admin', 'property_admin')
  deactivateOutlet(@Param('id') id: string) {
    return this.outletService.deactivate(id);
  }

  // ─── Room/table destinations ───
  @Get('rooms')
  @Roles('group_admin', 'property_admin', 'manager')
  listRooms(@Query('propertyId') propertyId: string) {
    return this.locationService.listRooms(propertyId);
  }

  @Post('rooms')
  @Roles('group_admin', 'property_admin')
  createRoom(@Body(new ZodValidationPipe(CreateRoomSchema)) body: CreateRoom) {
    return this.locationService.createRoom(body);
  }

  @Put('rooms/:id')
  @Roles('group_admin', 'property_admin')
  updateRoom(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateRoomSchema)) body: UpdateRoom,
  ) {
    return this.locationService.updateRoom(id, body);
  }

  @Delete('rooms/:id')
  @Roles('group_admin', 'property_admin')
  removeRoom(@Param('id') id: string) {
    return this.locationService.removeRoom(id);
  }

  @Get('tables')
  @Roles('group_admin', 'property_admin', 'manager')
  listTables(@Query('outletId') outletId: string) {
    return this.locationService.listTables(outletId);
  }

  @Post('tables')
  @Roles('group_admin', 'property_admin')
  createTable(@Body(new ZodValidationPipe(CreateTableSchema)) body: CreateTable) {
    return this.locationService.createTable(body);
  }

  @Put('tables/:id')
  @Roles('group_admin', 'property_admin')
  updateTable(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateTableSchema)) body: UpdateTable,
  ) {
    return this.locationService.updateTable(id, body);
  }

  @Delete('tables/:id')
  @Roles('group_admin', 'property_admin')
  removeTable(@Param('id') id: string) {
    return this.locationService.removeTable(id);
  }

  // ─── Menu Items (shared dish database) ───
  @Get('menu-items')
  @Roles('group_admin', 'property_admin', 'manager')
  listMenuItems(@Query('propertyId') propertyId: string) {
    return this.menuItemService.list(propertyId);
  }

  @Get('menu-items/:id')
  @Roles('group_admin', 'property_admin', 'manager')
  getMenuItem(@Param('id') id: string) {
    return this.menuItemService.getById(id);
  }

  @Post('menu-items')
  @Roles('group_admin', 'property_admin')
  createMenuItem(@Body(new ZodValidationPipe(CreateMenuItemSchema)) body: CreateMenuItem) {
    return this.menuItemService.create(body);
  }

  @Put('menu-items/:id')
  @Roles('group_admin', 'property_admin')
  updateMenuItem(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateMenuItemSchema)) body: UpdateMenuItem,
  ) {
    return this.menuItemService.update(id, body);
  }

  @Delete('menu-items/:id')
  @Roles('group_admin', 'property_admin')
  deactivateMenuItem(@Param('id') id: string) {
    return this.menuItemService.deactivate(id);
  }

  @Post('menu-items/:id/translations')
  @Roles('group_admin', 'property_admin')
  addTranslation(
    @CurrentUser() user: StaffUserData,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(CreateMenuItemTranslationSchema))
    body: CreateMenuItemTranslation,
  ) {
    return this.menuItemService.addTranslation(id, body, user.id);
  }

  @Post('menu-items/:id/modifiers')
  @Roles('group_admin', 'property_admin')
  addModifierGroup(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(CreateModifierGroupSchema)) body: CreateModifierGroup,
  ) {
    return this.menuItemService.addModifierGroup(id, body);
  }

  // ─── Outlet Menu (bind dishes to outlets + price) ───
  @Get('outlet-menu')
  @Roles('group_admin', 'property_admin', 'manager')
  listOutletMenu(@Query('outletId') outletId: string) {
    return this.outletMenuService.list(outletId);
  }

  @Post('outlet-menu')
  @Roles('group_admin', 'property_admin')
  bindToOutlet(@Body(new ZodValidationPipe(BindOutletMenuItemSchema)) body: BindOutletMenuItem) {
    return this.outletMenuService.bind(body);
  }

  @Put('outlet-menu/:id')
  @Roles('group_admin', 'property_admin')
  updateOutletMenu(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateOutletMenuItemSchema)) body: UpdateOutletMenuItem,
  ) {
    return this.outletMenuService.update(id, body);
  }

  @Delete('outlet-menu/:id')
  @Roles('group_admin', 'property_admin')
  removeFromOutlet(@Param('id') id: string) {
    return this.outletMenuService.remove(id);
  }

  @Post('outlet-menu/:id/promotions')
  @Roles('group_admin', 'property_admin', 'manager')
  createPromotion(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(CreatePromotionSchema)) body: CreatePromotion,
  ) {
    return this.outletMenuService.createPromotion(id, body);
  }

  @Put('promotions/:id')
  @Roles('group_admin', 'property_admin', 'manager')
  updatePromotion(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdatePromotionSchema)) body: UpdatePromotion,
  ) {
    return this.outletMenuService.updatePromotion(id, body);
  }

  @Delete('promotions/:id')
  @Roles('group_admin', 'property_admin', 'manager')
  deletePromotion(@Param('id') id: string) {
    return this.outletMenuService.deletePromotion(id);
  }

  @Post('outlet-menu/:id/recommendations')
  @Roles('group_admin', 'property_admin', 'manager')
  createRecommendation(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(CreateMenuRecommendationSchema)) body: CreateMenuRecommendation,
  ) {
    return this.outletMenuService.createRecommendation(id, body);
  }

  @Delete('recommendations/:id')
  @Roles('group_admin', 'property_admin', 'manager')
  deleteRecommendation(@Param('id') id: string) {
    return this.outletMenuService.deleteRecommendation(id);
  }

  // ─── QR Generation ───
  @Post('qr/generate')
  @Roles('group_admin', 'property_admin')
  generateQr(
    @CurrentUser() user: StaffUserData,
    @Body(new ZodValidationPipe(GenerateQrBatchSchema)) body: GenerateQrBatch,
  ) {
    return this.qrService.generateBatch(body, user.id);
  }

  @Get('qr/pdf')
  @Roles('group_admin', 'property_admin')
  async downloadQrPdf(
    @Query('outletId') outletId: string,
    @Query('tokenIds') tokenIds: string,
    @Res() reply: FastifyReply,
  ) {
    const ids = [...new Set((tokenIds ?? '').split(',').filter(Boolean))];
    const pdf = await this.qrService.renderPdf(outletId, ids);
    reply
      .type('application/pdf')
      .header('Content-Disposition', `attachment; filename="${pdf.fileName}"`)
      .header('Cache-Control', 'private, no-store')
      .send(Buffer.from(pdf.bytes));
  }

  @Post('qr/rotate')
  @Roles('group_admin', 'property_admin')
  rotateQr(
    @CurrentUser() user: StaffUserData,
    @Body(new ZodValidationPipe(RotateQrBatchSchema)) body: RotateQrBatch,
  ) {
    return this.qrService.rotateOutletTokens(body.outletId, user.id);
  }

  @Delete('qr/:id')
  @Roles('group_admin', 'property_admin')
  revokeQr(@CurrentUser() user: StaffUserData, @Param('id') id: string) {
    return this.qrService.revoke(id, user.id);
  }

  // ─── Users & Roles ───
  @Get('users')
  @Roles('group_admin', 'property_admin')
  listUsers(@CurrentUser() user: StaffUserData) {
    return this.userService.list(user);
  }

  @Post('users')
  @Roles('group_admin', 'property_admin')
  createUser(
    @CurrentUser() user: StaffUserData,
    @Body(new ZodValidationPipe(CreateAdminUserSchema)) body: CreateAdminUser,
  ) {
    return this.userService.create(body, user.id);
  }

  @Get('users/:id/roles')
  @Roles('group_admin', 'property_admin')
  getUserRoles(@Param('id') id: string) {
    return this.userService.getRoles(id);
  }

  @Post('users/:id/roles')
  @Roles('group_admin', 'property_admin')
  assignRole(
    @CurrentUser() user: StaffUserData,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(AssignRoleSchema)) body: AssignRole,
  ) {
    return this.userService.assignRole(id, body, user.id);
  }

  @Delete('users/:id/roles/:roleId')
  @Roles('group_admin', 'property_admin')
  removeRole(@CurrentUser() user: StaffUserData, @Param('roleId') roleId: string) {
    return this.userService.removeRole(roleId, user.id);
  }

  // ─── Immutable audit history ───
  @Get('audit')
  @Roles('group_admin', 'property_admin')
  queryAudit(@Query(new ZodValidationPipe(AuditQuerySchema)) query: AuditQuery) {
    return this.auditService.query(query);
  }

  // ─── Privacy & data-subject requests ───
  @Get('privacy/consents')
  @Roles('group_admin', 'property_admin')
  listConsents(
    @Query('propertyId') propertyId: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.adminPrivacyService.listConsents(propertyId, limit ? Number(limit) : 200, cursor);
  }

  @Post('privacy/dsar/export')
  @Roles('group_admin', 'property_admin')
  exportDsar(@CurrentUser() user: StaffUserData, @Body() body: { userId: string }) {
    return this.adminPrivacyService.exportDsar(body.userId, user);
  }

  @Post('privacy/dsar/erase')
  @Roles('group_admin', 'property_admin')
  eraseDsar(@CurrentUser() user: StaffUserData, @Body() body: { userId: string; reason: string }) {
    return this.adminPrivacyService.eraseDsar(body.userId, body.reason, user);
  }
}
