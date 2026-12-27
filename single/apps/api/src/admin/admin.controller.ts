import { terminalStatement } from '../payment/terminal-review.js';
import { groupEdit } from '../staff/custom-groups.js';
import { AllowTask } from '../staff/tasks.js';
import { taskEdit, type TaskEdit } from '../staff/tasks.js';
import { operationsEdit, simulate } from '../manager/pos-operations.js';
import { transactionEdit } from '../manager/transaction-policy.js';
import { policyEdit } from '../order/breakfast-policy.js';
import { permissionEdit } from '../order/breakfast-access.js';
import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
  ParseUUIDPipe,
  HttpCode,
} from '@nestjs/common';
import { z } from 'zod';
import type { FastifyReply } from 'fastify';
import {
  BindOutletMenuItemSchema,
  AssignRoleSchema,
  AuditQuerySchema,
  CreateAdminUserSchema,
  CreateStaffBadgeSchema,
  CreateStaffInvitationSchema,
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
  UpdateGuestExperienceSchema,
  UpdatePromotionSchema,
  UpdateRoomSchema,
  UpdateTableSchema,
  UpdateAllergenPolicySchema,
  RetentionPolicySchema,
  IssueStaffPasswordResetSchema,
  StaffDirectoryQuerySchema,
  StaffSensitiveActionSchema,
  UpdateStaffProfileSchema,
  UpdateStaffStatusSchema,
} from '@hotelqr/contracts';
import type {
  BindOutletMenuItem,
  AssignRole,
  AuditQuery,
  CreateAdminUser,
  CreateStaffBadge,
  CreateStaffInvitation,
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
  UpdateGuestExperience,
  UpdatePromotion,
  UpdateRoom,
  UpdateTable,
  UpdateAllergenPolicy,
  RetentionPolicy,
  IssueStaffPasswordReset,
  StaffDirectoryQuery,
  StaffSensitiveAction,
  UpdateStaffProfile,
  UpdateStaffStatus,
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
import { Throttle } from '@nestjs/throttler';
import {
  QrDesignPreviewQuerySchema,
  QrExportQuerySchema,
  QrPdfQuerySchema,
  UpdateQrDesignSchema,
} from '@hotelqr/contracts';
import type { QrDesignPreviewQuery, QrExportQuery, UpdateQrDesign } from '@hotelqr/contracts';
import { QrDesignService } from './qr-design.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';

import { AuditService } from '../audit/audit.service.js';
import { RetentionPolicyService } from '../privacy/retention-policy.service.js';
import { FinancialArchiveService } from '../privacy/financial-archive.service.js';
import { ModernAuthService } from '../auth/modern-auth.service.js';
import { StaffManagementService } from '../auth/staff-management.service.js';
import { AuthService } from '../auth/auth.service.js';

const replaceInvitationSchema = z
  .object({
    propertyId: z.uuid(),
    invitedAt: z.iso.datetime(),
    email: z.email(),
  })
  .strict();
const correctInvitationSchema = replaceInvitationSchema.extend({
  newEmail: CreateStaffInvitationSchema.shape.email,
});
const signInEmailSchema = correctInvitationSchema
  .omit({ invitedAt: true })
  .extend({ updatedAt: z.iso.datetime() });
const editDraftSchema = z
  .object({
    row: CreateStaffInvitationSchema.strict(),
    newEmail: CreateStaffInvitationSchema.shape.email.nullable(),
  })
  .strict();

const roleValues = AssignRoleSchema.pick({ role: true })
  .extend({ outletId: z.string().uuid().nullable() })
  .strict();
const editRoleSchema = roleValues.extend({ propertyId: z.string().uuid(), expected: roleValues });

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
    private readonly qrDesignService: QrDesignService,
    private readonly adminPrivacyService: AdminPrivacyService,
    private readonly locationService: AdminLocationService,
    private readonly auditService: AuditService,
    private readonly retentionPolicy: RetentionPolicyService,
    private readonly financialArchives: FinancialArchiveService,
    private readonly modernAuth: ModernAuthService,
    private readonly staffManagement: StaffManagementService,
    private readonly auth: AuthService,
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
  @Roles('group_admin')
  getProperty(@Param('id') id: string) {
    return this.propertyService.getById(id);
  }

  @Put('properties/:id')
  @Roles('group_admin')
  updateProperty(
    @CurrentUser() user: StaffUserData,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdatePropertySchema)) body: UpdateProperty,
  ) {
    return this.propertyService.update(id, body, user.id);
  }

  @Put('properties/:id/guest-experience')
  @Roles('group_admin', 'property_admin')
  updateGuestExperience(
    @CurrentUser() user: StaffUserData,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateGuestExperienceSchema)) body: UpdateGuestExperience,
  ) {
    return this.propertyService.updateGuestExperience(id, body, user.id);
  }

  @Put('properties/:id/currency-display')
  @Roles('group_admin')
  updateCurrencyDisplay(
    @CurrentUser() user: StaffUserData,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(CurrencyDisplayInputSchema)) body: CurrencyDisplayInput,
  ) {
    return this.propertyService.updateCurrencyDisplay(id, body, user.id);
  }

  @Put('properties/:id/allergen-policy')
  @Roles('group_admin')
  updateAllergenPolicy(
    @CurrentUser() user: StaffUserData,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateAllergenPolicySchema)) body: UpdateAllergenPolicy,
  ) {
    return this.propertyService.updateAllergenPolicy(id, body, user.id);
  }

  @Get('properties/:id/retention-policy')
  @Roles('group_admin')
  getRetentionPolicy(@Param('id') id: string) {
    return this.retentionPolicy.get(id);
  }

  @Put('properties/:id/retention-policy')
  @Roles('group_admin')
  updateRetentionPolicy(
    @CurrentUser() user: StaffUserData,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(RetentionPolicySchema)) body: RetentionPolicy,
  ) {
    return this.retentionPolicy.update(id, body, user.id);
  }

  @Get('properties/:id/financial-archives')
  @Roles('group_admin')
  listFinancialArchives(@Param('id') id: string) {
    return this.financialArchives.list(id);
  }

  @Post('properties/:id/financial-archives/:year')
  @Roles('group_admin')
  createFinancialArchive(
    @CurrentUser() user: StaffUserData,
    @Param('id') id: string,
    @Param('year') year: string,
  ) {
    return this.financialArchives.archiveYear(id, Number(year), user.id);
  }

  // ─── Outlets ───
  @Get('outlets')
  @AllowTask(
    'outlets.read',
    'qr.print',
    'destinations.read',
    'menus.read',
    'catalogue.read',
    'catalogue.edit',
  )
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
  @AllowTask('qr.print', 'destinations.read')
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
  @AllowTask('qr.print', 'destinations.read', 'restaurant.read')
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
  @AllowTask('catalogue.read', 'catalogue.edit', 'menus.read')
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
  @AllowTask('catalogue.edit')
  @Roles('group_admin', 'property_admin')
  createMenuItem(
    @Body(new ZodValidationPipe(CreateMenuItemSchema)) body: CreateMenuItem,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.menuItemService.create(body, user.id);
  }

  @Put('menu-items/:id')
  @AllowTask('catalogue.edit')
  @Roles('group_admin', 'property_admin')
  updateMenuItem(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateMenuItemSchema)) body: UpdateMenuItem,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.menuItemService.update(id, body, user.id);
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
  @AllowTask('menus.read')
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
  @Get('properties/:id/qr-design')
  @AllowTask('qr.print')
  @Roles('group_admin', 'property_admin')
  readQrDesign(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: StaffUserData,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    reply.header('Cache-Control', 'private, no-store');
    return this.qrDesignService.read(id, user);
  }

  @Post('properties/:id/qr-design')
  @Roles('group_admin')
  @HttpCode(200)
  updateQrDesign(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: StaffUserData,
    @Body(new ZodValidationPipe(UpdateQrDesignSchema)) body: UpdateQrDesign,
  ) {
    return this.qrDesignService.update(id, body, user);
  }

  @Get('properties/:id/qr-design/preview')
  @AllowTask('qr.print')
  @Roles('group_admin', 'property_admin')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  previewQrDesign(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: StaffUserData,
    @Query(new ZodValidationPipe(QrDesignPreviewQuerySchema)) query: QrDesignPreviewQuery,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    reply.header('Cache-Control', 'private, no-store');
    return this.qrDesignService.preview(id, query, user);
  }

  @Post('qr/generate')
  @AllowTask('qr.print')
  @Roles('group_admin', 'property_admin')
  async generateQr(
    @CurrentUser() user: StaffUserData,
    @Body(new ZodValidationPipe(GenerateQrBatchSchema)) body: GenerateQrBatch,
  ) {
    await this.qrDesignService.authorizeOutlet(body.outletId, user);
    return this.qrService.generateBatch(body, user.id);
  }

  @Get('qr/pdf')
  @AllowTask('qr.print')
  @Roles('group_admin', 'property_admin')
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  async downloadQrPdf(
    @CurrentUser() user: StaffUserData,
    @Query(new ZodValidationPipe(QrPdfQuerySchema)) query: QrExportQuery,
    @Res() reply: FastifyReply,
  ) {
    await this.qrDesignService.authorizeOutlet(query.outletId, user);
    const pdf = await this.qrService.renderPdf(query.outletId, query.tokenIds, query.paperSize);
    reply
      .type('application/pdf')
      .header('Content-Disposition', `attachment; filename="${pdf.fileName}"`)
      .header('Cache-Control', 'private, no-store')
      .header('X-QR-Design', pdf.design)
      .header('X-QR-Paper-Size', query.paperSize.toUpperCase())
      .send(Buffer.from(pdf.bytes.buffer, pdf.bytes.byteOffset, pdf.bytes.byteLength));
  }

  @Get('qr/export')
  @AllowTask('qr.print')
  @Roles('group_admin', 'property_admin')
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  async exportQr(
    @CurrentUser() user: StaffUserData,
    @Query(new ZodValidationPipe(QrExportQuerySchema)) query: QrExportQuery,
    @Res() reply: FastifyReply,
  ) {
    await this.qrDesignService.authorizeOutlet(query.outletId, user);
    const result = await this.qrService.streamExport(
      query.outletId,
      query.tokenIds,
      query.format,
      query.paperSize,
    );
    if (query.format === 'pdf') reply.header('X-QR-Paper-Size', query.paperSize.toUpperCase());
    return reply
      .type(result.contentType)
      .header('Content-Disposition', `attachment; filename="${result.fileName}"`)
      .header('Cache-Control', 'private, no-store')
      .header('X-QR-Design', result.design)
      .send(result.stream);
  }

  @Post('qr/rotate')
  @Roles('group_admin', 'property_admin')
  async rotateQr(
    @CurrentUser() user: StaffUserData,
    @Body(new ZodValidationPipe(RotateQrBatchSchema)) body: RotateQrBatch,
  ) {
    await this.qrDesignService.authorizeOutlet(body.outletId, user);
    return this.qrService.rotateOutletTokens(body.outletId, user.id);
  }

  @Delete('qr/:id')
  @Roles('group_admin', 'property_admin')
  async revokeQr(@CurrentUser() user: StaffUserData, @Param('id', new ParseUUIDPipe()) id: string) {
    await this.qrDesignService.authorizeToken(id, user);
    return this.qrService.revoke(id, user.id);
  }

  // ─── Users & Roles ───
  @Get('users')
  @Roles('group_admin')
  listUsers(@CurrentUser() user: StaffUserData) {
    return this.userService.list(user);
  }

  @Post('users')
  @Roles('group_admin')
  createUser(
    @CurrentUser() user: StaffUserData,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @Body(new ZodValidationPipe(CreateAdminUserSchema)) body: CreateAdminUser,
  ) {
    this.requireStepUp(stepUpToken, user.id);
    return this.userService.create(body, user);
  }

  @Get('properties/:propertyId/pos-operations')
  @Roles('group_admin')
  posOperations(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
  ) {
    return this.userService.posOperations(p, actor);
  }
  @Put('properties/:propertyId/pos-operations')
  @Roles('group_admin')
  savePosOperations(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Headers('x-step-up-token') proof: string | undefined,
    @Body(new ZodValidationPipe(operationsEdit)) edit: z.infer<typeof operationsEdit>,
  ) {
    this.requireStepUp(proof, actor.id);
    return this.userService.posOperations(p, actor, edit);
  }
  @Post('properties/:propertyId/pos-operations/statement')
  @Roles('group_admin')
  checkStatement(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Headers('x-step-up-token') proof: string | undefined,
    @Body(new ZodValidationPipe(terminalStatement)) rows: z.infer<typeof terminalStatement>,
  ) {
    this.requireStepUp(proof, actor.id);
    return this.userService.checkStatement(p, actor, rows);
  }
  @Post('properties/:propertyId/pos-operations/simulate')
  @Roles('group_admin')
  simulateBank(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(simulate)) data: z.infer<typeof simulate>,
  ) {
    return this.userService.posOperations(p, actor, undefined, data);
  }
  @Get('properties/:propertyId/transaction-privileges')
  @Roles('group_admin')
  transactionSettings(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
  ) {
    return this.userService.transactionSettings(p, actor);
  }
  @Put('properties/:propertyId/transaction-privileges')
  @Roles('group_admin')
  saveTransactionSettings(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Headers('x-step-up-token') proof: string | undefined,
    @Body(new ZodValidationPipe(transactionEdit)) body: z.infer<typeof transactionEdit>,
  ) {
    this.requireStepUp(proof, actor.id);
    return this.userService.transactionSettings(p, actor, body);
  }
  @Get('properties/:propertyId/credentials')
  @Roles('group_admin')
  @Header('Cache-Control', 'private, no-store')
  vault(@Param('propertyId', ParseUUIDPipe) p: string, @CurrentUser() actor: StaffUserData) {
    return this.userService.credentialVault(p, actor);
  }

  @Post('properties/:propertyId/credentials')
  @Roles('group_admin')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(200)
  updateVault(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @CurrentUser() actor: StaffUserData,
    @Headers('x-step-up-token') proof: string | undefined,
    @Body() body: unknown,
  ) {
    this.requireStepUp(proof, actor.id);
    return this.userService.credentialVault(p, actor, body ?? null);
  }

  @Get('properties/:propertyId/access-groups')
  @Roles('group_admin')
  @Header('Cache-Control', 'private, no-store')
  groups(@CurrentUser() actor: StaffUserData, @Param('propertyId', ParseUUIDPipe) p: string) {
    return this.userService.customGroups(p, actor);
  }
  @Put('properties/:propertyId/access-groups')
  @Roles('group_admin')
  saveGroup(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Headers('x-step-up-token') proof: string | undefined,
    @Body(new ZodValidationPipe(groupEdit)) edit: z.infer<typeof groupEdit>,
  ) {
    this.requireStepUp(proof, actor.id);
    return this.userService.customGroups(p, actor, edit);
  }

  @Get('properties/:propertyId/access-health')
  @Roles('group_admin')
  @Header('Cache-Control', 'private, no-store')
  staffAccessHealth(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
  ) {
    return this.userService.staffAccessHealth(actor, p);
  }

  @Get('properties/:propertyId/access-review/:targetId')
  @Roles('group_admin')
  @Header('Cache-Control', 'private, no-store')
  reviewStaff(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Param('targetId', ParseUUIDPipe) id: string,
  ) {
    return this.userService.reviewStaff(actor, p, id);
  }

  @Put('properties/:propertyId/page-access')
  @Roles('group_admin')
  savePageAccess(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Headers('x-step-up-token') proof: string | undefined,
    @Body(new ZodValidationPipe(taskEdit)) edit: TaskEdit,
  ) {
    this.requireStepUp(proof, actor.id);
    return this.userService.savePageAccess(p, actor, edit);
  }

  @Get('properties/:propertyId/breakfast')
  @Roles('group_admin')
  breakfastSettings(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
  ) {
    return this.userService.breakfastSettings(p, actor);
  }
  @Put('properties/:propertyId/breakfast')
  @Roles('group_admin')
  saveBreakfastSettings(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Headers('x-step-up-token') proof: string | undefined,
    @Body(new ZodValidationPipe(policyEdit)) body: z.infer<typeof policyEdit>,
  ) {
    this.requireStepUp(proof, actor.id);
    return this.userService.breakfastSettings(p, actor, body);
  }
  @Get('users/:id/breakfast-permissions/:propertyId')
  @Roles('group_admin')
  breakfastAccess(
    @CurrentUser() actor: StaffUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    return this.userService.breakfastPermissions(id, propertyId, actor);
  }
  @Put('users/:id/breakfast-permissions/:propertyId')
  @Roles('group_admin')
  updateBreakfastAccess(
    @CurrentUser() actor: StaffUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Headers('x-step-up-token') proof: string | undefined,
    @Body(new ZodValidationPipe(permissionEdit)) body: z.infer<typeof permissionEdit>,
  ) {
    this.requireStepUp(proof, actor.id);
    return this.userService.breakfastPermissions(id, propertyId, actor, body);
  }

  @Get('users/:id/roles')
  @Roles('group_admin')
  getUserRoles(@CurrentUser() user: StaffUserData, @Param('id') id: string) {
    return this.userService.getRoles(id, user);
  }

  @Post('users/:id/roles')
  @Roles('group_admin')
  assignRole(
    @CurrentUser() user: StaffUserData,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(AssignRoleSchema)) body: AssignRole,
  ) {
    this.requireStepUp(stepUpToken, user.id);
    return this.userService.assignRole(id, body, user);
  }

  @Patch('users/:id/roles/:roleId')
  @Roles('group_admin')
  editRole(
    @CurrentUser() user: StaffUserData,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('roleId', ParseUUIDPipe) roleId: string,
    @Body(new ZodValidationPipe(editRoleSchema)) body: z.infer<typeof editRoleSchema>,
  ) {
    this.requireStepUp(stepUpToken, user.id);
    return this.userService.editRole(id, roleId, body, user);
  }

  @Delete('users/:id/roles/:roleId')
  @Roles('group_admin')
  removeRole(
    @CurrentUser() user: StaffUserData,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @Param('roleId') roleId: string,
  ) {
    this.requireStepUp(stepUpToken, user.id);
    return this.userService.removeRole(roleId, user);
  }

  @Get('staff')
  @Roles('group_admin')
  staffDirectory(
    @CurrentUser() user: StaffUserData,
    @Query(new ZodValidationPipe(StaffDirectoryQuerySchema)) query: StaffDirectoryQuery,
  ) {
    return this.staffManagement.directory(user, query);
  }

  @Get('properties/:propertyId/staff-invitation-queue')
  @Roles('group_admin')
  invitationQueue(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Res({ passthrough: true }) response: FastifyReply,
  ) {
    response.header('Cache-Control', 'private, no-store');
    return this.staffManagement.invitationQueue(user, propertyId);
  }

  @Patch('properties/:propertyId/staff-invitation-queue')
  @Roles('group_admin')
  editInvitationDraft(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @Body(new ZodValidationPipe(editDraftSchema)) body: z.infer<typeof editDraftSchema>,
  ) {
    if (!user.familyId || !user.mfaAt) this.requireStepUp(stepUpToken, user.id);
    return this.staffManagement.editInvitationDraft(user, propertyId, body);
  }

  @Post('properties/:propertyId/staff-invitation-queue/send')
  @Roles('group_admin')
  sendInvitationDraft(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @Body(new ZodValidationPipe(CreateStaffInvitationSchema.strict())) body: CreateStaffInvitation,
  ) {
    if (!user.familyId || !user.mfaAt) this.requireStepUp(stepUpToken, user.id);
    return this.staffManagement.sendInvitationDraft(user, propertyId, body);
  }

  @Post('staff/invitations')
  @Roles('group_admin')
  createStaffInvitation(
    @CurrentUser() user: StaffUserData,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @Body(new ZodValidationPipe(CreateStaffInvitationSchema)) body: CreateStaffInvitation,
    @Query('createOnly') createOnly?: string,
  ) {
    // The JWT guard checks the signed-in session's idle and absolute deadlines.
    // MCP's delegated actor has no login session and must supply the approval proof.
    if (!user.familyId || !user.mfaAt) this.requireStepUp(stepUpToken, user.id);
    return this.staffManagement.invite(user, body, createOnly === 'true');
  }

  @Post('staff/:id/invitations/resend')
  @Roles('group_admin')
  resendStaffInvitation(
    @CurrentUser() user: StaffUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @Body(new ZodValidationPipe(replaceInvitationSchema))
    body: z.infer<typeof replaceInvitationSchema>,
  ) {
    if (!user.familyId || !user.mfaAt) this.requireStepUp(stepUpToken, user.id);
    return this.staffManagement.replaceInvitation('resend', user, id, body);
  }

  @Post('staff/:id/invitations/reissue')
  @Roles('group_admin')
  reissueStaffInvitation(
    @CurrentUser() user: StaffUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @Body(new ZodValidationPipe(replaceInvitationSchema))
    body: z.infer<typeof replaceInvitationSchema>,
  ) {
    if (!user.familyId || !user.mfaAt) this.requireStepUp(stepUpToken, user.id);
    return this.staffManagement.replaceInvitation('reissue', user, id, body);
  }

  @Post('staff/:id/invitations/delete')
  @Roles('group_admin')
  deleteStaffInvitation(
    @CurrentUser() user: StaffUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @Body(new ZodValidationPipe(replaceInvitationSchema))
    body: z.infer<typeof replaceInvitationSchema>,
  ) {
    if (!user.familyId || !user.mfaAt) this.requireStepUp(stepUpToken, user.id);
    return this.staffManagement.replaceInvitation('delete', user, id, body);
  }

  @Post('staff/:id/invitations/correct')
  @Roles('group_admin')
  correctStaffInvitation(
    @CurrentUser() user: StaffUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @Body(new ZodValidationPipe(correctInvitationSchema))
    body: z.infer<typeof correctInvitationSchema>,
  ) {
    if (!user.familyId || !user.mfaAt) this.requireStepUp(stepUpToken, user.id);
    return this.staffManagement.replaceInvitation('correct', user, id, body);
  }

  @Patch('staff/:id/email')
  @Roles('group_admin')
  changeStaffEmail(
    @CurrentUser() user: StaffUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @Body(new ZodValidationPipe(signInEmailSchema)) body: z.infer<typeof signInEmailSchema>,
  ) {
    this.requireStepUp(stepUpToken, user.id);
    return this.staffManagement.changeSignInEmail(user, id, body);
  }

  @Patch('staff/:id/profile')
  @Roles('group_admin')
  updateStaffProfile(
    @CurrentUser() user: StaffUserData,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateStaffProfileSchema)) body: UpdateStaffProfile,
  ) {
    return this.staffManagement.updateProfile(user, id, body);
  }

  @Patch('staff/:id/status')
  @Roles('group_admin')
  updateStaffStatus(
    @CurrentUser() user: StaffUserData,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateStaffStatusSchema)) body: UpdateStaffStatus,
  ) {
    this.requireStepUp(stepUpToken, user.id);
    return this.staffManagement.updateStatus(user, id, body);
  }

  @Post('staff/:id/password-reset')
  @Roles('group_admin')
  issueStaffPasswordReset(
    @CurrentUser() user: StaffUserData,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(IssueStaffPasswordResetSchema)) body: IssueStaffPasswordReset,
  ) {
    this.requireStepUp(stepUpToken, user.id);
    return this.staffManagement.issuePasswordReset(user, id, body.expiresInHours, body.reason);
  }

  @Post('staff/:id/mfa-reset')
  @Roles('group_admin')
  resetStaffMfa(
    @CurrentUser() user: StaffUserData,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(StaffSensitiveActionSchema)) body: StaffSensitiveAction,
  ) {
    this.requireStepUp(stepUpToken, user.id);
    return this.staffManagement.resetMfa(user, id, body.reason);
  }

  @Get('staff/:id/sessions')
  @Roles('group_admin')
  listStaffSessions(@CurrentUser() user: StaffUserData, @Param('id') id: string) {
    return this.staffManagement.listSessions(user, id);
  }

  @Delete('staff/:id/sessions')
  @Roles('group_admin')
  revokeStaffSessions(
    @CurrentUser() user: StaffUserData,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(StaffSensitiveActionSchema)) body: StaffSensitiveAction,
  ) {
    this.requireStepUp(stepUpToken, user.id);
    return this.staffManagement.revokeSessions(user, id, body.reason);
  }

  @Get('users/:id/badges')
  @Roles('group_admin')
  listStaffBadges(@CurrentUser() user: StaffUserData, @Param('id') id: string) {
    return this.modernAuth.listBadges(user, id);
  }

  @Post('users/:id/badges')
  @Roles('group_admin')
  createStaffBadge(
    @CurrentUser() user: StaffUserData,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(CreateStaffBadgeSchema)) body: CreateStaffBadge,
  ) {
    this.requireStepUp(stepUpToken, user.id);
    return this.modernAuth.createBadge(user, id, body.label, body.pin, body.expiresAt);
  }

  @Delete('badges/:id')
  @Roles('group_admin')
  revokeStaffBadge(
    @CurrentUser() user: StaffUserData,
    @Headers('x-step-up-token') stepUpToken: string | undefined,
    @Param('id') id: string,
  ) {
    this.requireStepUp(stepUpToken, user.id);
    return this.modernAuth.revokeBadge(user, id);
  }

  // ─── Immutable audit history ───
  @Get('audit')
  @Roles('group_admin')
  queryAudit(@Query(new ZodValidationPipe(AuditQuerySchema)) query: AuditQuery) {
    return this.auditService.query(query);
  }

  // ─── Privacy & data-subject requests ───
  @Get('privacy/consents')
  @Roles('group_admin')
  listConsents(
    @Query('propertyId') propertyId: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.adminPrivacyService.listConsents(propertyId, limit ? Number(limit) : 200, cursor);
  }

  @Post('privacy/dsar/export')
  @Roles('group_admin')
  exportDsar(@CurrentUser() user: StaffUserData, @Body() body: { userId: string }) {
    return this.adminPrivacyService.exportDsar(body.userId, user);
  }

  @Post('privacy/dsar/erase')
  @Roles('group_admin')
  eraseDsar(@CurrentUser() user: StaffUserData, @Body() body: { userId: string; reason: string }) {
    return this.adminPrivacyService.eraseDsar(body.userId, body.reason, user);
  }

  private requireStepUp(token: string | undefined, userId: string) {
    if (!this.auth.verifyStepUp(token, userId)) {
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Fresh multi-factor verification is required for this action',
        },
      });
    }
  }
}
