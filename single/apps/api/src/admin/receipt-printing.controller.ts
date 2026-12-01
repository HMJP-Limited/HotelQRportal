import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply } from 'fastify';
import { ReceiptPreviewQuerySchema, UpdateReceiptPrintSchema } from '@hotelqr/contracts';
import type { ReceiptPreviewQuery, UpdateReceiptPrint } from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { ReceiptPrintingService } from './receipt-printing.service.js';

@Controller('api/v1/admin/properties/:propertyId/receipt-printing')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class ReceiptPrintingController {
  constructor(private readonly receipts: ReceiptPrintingService) {}

  @Get()
  read(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.receipts.read(propertyId, actor);
  }

  @Put()
  update(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Body(new ZodValidationPipe(UpdateReceiptPrintSchema)) body: UpdateReceiptPrint,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.receipts.update(propertyId, body, actor);
  }

  @Get('preview.pdf')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async preview(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Query(new ZodValidationPipe(ReceiptPreviewQuerySchema)) query: ReceiptPreviewQuery,
    @CurrentUser() actor: StaffUserData,
    @Res() reply: FastifyReply,
  ) {
    const pdf = await this.receipts.preview(propertyId, query, actor);
    return reply
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Disposition', `attachment; filename="${pdf.fileName}"`)
      .type('application/pdf')
      .send(Buffer.from(pdf.bytes));
  }
}
