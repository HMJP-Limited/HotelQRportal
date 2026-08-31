import { Controller, Get, Post, Put, Delete, Body, Param, Query, UseGuards } from '@nestjs/common';
import {
  AdminPropertyService,
  AdminOutletService,
  AdminMenuItemService,
  AdminOutletMenuService,
  AdminUserService,
  AdminQrService,
  AdminPrivacyService,
} from './admin.services.js';
import { Roles } from '../auth/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { CurrentUser } from '../common/decorators/request.decorators.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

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
  ) {}

  // ─── Properties ───
  @Get('properties')
  @Roles('group_admin', 'property_admin')
  listProperties(@CurrentUser() user: StaffUserData) {
    return this.propertyService.list(user);
  }

  @Post('properties')
  @Roles('group_admin')
  createProperty(@Body() body: any) {
    return this.propertyService.create(body);
  }

  @Get('properties/:id')
  @Roles('group_admin', 'property_admin')
  getProperty(@Param('id') id: string) {
    return this.propertyService.getById(id);
  }

  @Put('properties/:id')
  @Roles('group_admin', 'property_admin')
  updateProperty(@Param('id') id: string, @Body() body: any) {
    return this.propertyService.update(id, body);
  }

  // ─── Outlets ───
  @Get('outlets')
  @Roles('group_admin', 'property_admin', 'manager')
  listOutlets(@Query('propertyId') propertyId: string) {
    return this.outletService.list(propertyId);
  }

  @Post('outlets')
  @Roles('group_admin', 'property_admin')
  createOutlet(@Body() body: any) {
    return this.outletService.create(body);
  }

  // ─── Menu Items (shared dish database) ───
  @Get('menu-items')
  @Roles('group_admin', 'property_admin', 'manager')
  listMenuItems(@Query('propertyId') propertyId: string) {
    return this.menuItemService.list(propertyId);
  }

  @Post('menu-items')
  @Roles('group_admin', 'property_admin')
  createMenuItem(@Body() body: any) {
    return this.menuItemService.create(body);
  }

  @Put('menu-items/:id')
  @Roles('group_admin', 'property_admin')
  updateMenuItem(@Param('id') id: string, @Body() body: any) {
    return this.menuItemService.update(id, body);
  }

  @Post('menu-items/:id/translations')
  @Roles('group_admin', 'property_admin')
  addTranslation(@Param('id') id: string, @Body() body: any) {
    return this.menuItemService.addTranslation(id, body);
  }

  @Post('menu-items/:id/modifiers')
  @Roles('group_admin', 'property_admin')
  addModifierGroup(@Param('id') id: string, @Body() body: any) {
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
  bindToOutlet(@Body() body: any) {
    return this.outletMenuService.bind(body);
  }

  @Put('outlet-menu/:id')
  @Roles('group_admin', 'property_admin')
  updateOutletMenu(@Param('id') id: string, @Body() body: any) {
    return this.outletMenuService.update(id, body);
  }

  @Delete('outlet-menu/:id')
  @Roles('group_admin', 'property_admin')
  removeFromOutlet(@Param('id') id: string) {
    return this.outletMenuService.remove(id);
  }

  // ─── QR Generation ───
  @Post('qr/generate')
  @Roles('group_admin', 'property_admin')
  generateQr(@Body() body: { outletId: string; type: 'room' | 'table' }) {
    return this.qrService.generateBatch(body.outletId, body.type);
  }

  @Post('qr/rotate')
  @Roles('group_admin', 'property_admin')
  rotateQr(@Body() body: { outletId: string }) {
    return this.qrService.rotateOutletToken(body.outletId);
  }

  // ─── Users & Roles ───
  @Get('users')
  @Roles('group_admin', 'property_admin')
  listUsers(@CurrentUser() user: StaffUserData) {
    return this.userService.list(user);
  }

  @Post('users')
  @Roles('group_admin', 'property_admin')
  createUser(@Body() body: any) {
    return this.userService.create(body);
  }

  @Get('users/:id/roles')
  @Roles('group_admin', 'property_admin')
  getUserRoles(@Param('id') id: string) {
    return this.userService.getRoles(id);
  }

  @Post('users/:id/roles')
  @Roles('group_admin', 'property_admin')
  assignRole(@Param('id') id: string, @Body() body: any) {
    return this.userService.assignRole(id, body);
  }

  @Delete('users/:id/roles/:roleId')
  @Roles('group_admin', 'property_admin')
  removeRole(@Param('roleId') roleId: string) {
    return this.userService.removeRole(roleId);
  }
}
