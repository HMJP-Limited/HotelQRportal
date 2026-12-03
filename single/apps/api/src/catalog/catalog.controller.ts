import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply } from 'fastify';
import { readFile } from 'node:fs/promises';
import {
  ProductGalleryUpdateSchema,
  ProductImageUploadSchema,
  ProductOutletSettingsSchema,
  StockAdjustmentSchema,
} from '@hotelqr/contracts';
import type {
  ProductGalleryUpdate,
  ProductImageUpload,
  ProductOutletSettings,
  StockAdjustment,
} from '@hotelqr/contracts';
import { Roles } from '../auth/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { CurrentUser } from '../common/decorators/request.decorators.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { CatalogService } from './catalog.service.js';

@Controller('api/v1/admin/menu-items/:id')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('property_admin', 'group_admin')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}
  @Get('stock')
  stock(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.stock(id);
  }
  @Post('stock-adjustments')
  adjust(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(StockAdjustmentSchema)) input: StockAdjustment,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.catalog.adjust(id, input, user.id);
  }
  @Put('outlet-settings')
  settings(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(ProductOutletSettingsSchema)) input: ProductOutletSettings,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.catalog.outletSettings(id, input, user.id);
  }
  @Put('gallery')
  updateGallery(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(ProductGalleryUpdateSchema)) input: ProductGalleryUpdate,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.catalog.updateGallery(id, input, user.id);
  }

  @Post('image')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  uploadImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(ProductImageUploadSchema)) input: ProductImageUpload,
    @CurrentUser() user: StaffUserData,
  ) {
    return this.catalog.uploadImage(id, input, user.id);
  }
}

@Controller('api/v1/catalog/images')
export class ProductImageController {
  constructor(private readonly catalog: CatalogService) {}
  @Get('credits')
  async credits(@Res() reply: FastifyReply) {
    const html = await readFile(
      new URL('../../assets/catalog/product-image-credits.html', import.meta.url),
      'utf8',
    );
    return reply
      .header('Cache-Control', 'public, max-age=300')
      .header('X-Content-Type-Options', 'nosniff')
      .header(
        'Content-Security-Policy',
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
      )
      .type('text/html; charset=utf-8')
      .send(html);
  }
  @Get(':id/:filename')
  async image(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('filename') filename: string,
    @Res() reply: FastifyReply,
  ) {
    const hash = /^[a-f0-9]{64}\.webp$/.test(filename) ? filename.slice(0, -5) : '';
    const data = await this.catalog.image(id, hash);
    return reply
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .header('X-Content-Type-Options', 'nosniff')
      .header('ETag', `"${hash}"`)
      .type('image/webp')
      .send(data);
  }
}
