import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
  Res,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { OrderService } from './order.service.js';
import {
  AddTipInputSchema,
  IdempotencyKeySchema,
  OrderReviewInputSchema,
  PlaceOrderInputSchema,
  CustomerReceiptSchema,
  ReceiptPaperSchema,
} from '@hotelqr/contracts';
import type { AddTipInput, OrderReviewInput, PlaceOrderInput } from '@hotelqr/contracts';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { GuestSession } from '../common/decorators/request.decorators.js';
import type { GuestSessionData } from '../common/decorators/request.decorators.js';
import { GuestSessionGuard } from '../auth/guards/guest-session.guard.js';

@Controller('api/v1/orders')
@UseGuards(GuestSessionGuard)
export class OrderController {
  constructor(private readonly orderService: OrderService) {}

  /** POST /api/v1/orders — place order from validated cart (FR-OL-001). */
  @Post()
  async placeOrder(
    @GuestSession() session: GuestSessionData,
    @Body(new ZodValidationPipe(PlaceOrderInputSchema)) body: PlaceOrderInput,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.orderService.placeOrder(session.id, body, this.idempotencyKey(idempotencyKey));
  }

  /** GET /api/v1/orders/:id — order detail + status (FR-PE-001). */
  @Get(':id')
  async getOrder(@GuestSession() session: GuestSessionData, @Param('id') id: string) {
    return this.orderService.getOrder(id, session.id);
  }

  /** GET /api/v1/orders/:id/receipt — enforce payment and FIRS issuance gates. */
  @Get(':id/receipt')
  async getReceipt(@GuestSession() session: GuestSessionData, @Param('id') id: string) {
    return CustomerReceiptSchema.parse(await this.orderService.getReceipt(id, session.id));
  }

  /** GET /api/v1/orders/:id/receipt.pdf — printable/downloadable receipt. */
  @Get(':id/receipt.pdf')
  async getReceiptPdf(
    @GuestSession() session: GuestSessionData,
    @Param('id') id: string,
    @Res() reply: FastifyReply,
    @Query('paper') paper?: string,
    @Query('document') requested?: string,
    @Query('reprint') copy?: string,
  ) {
    const parsed = ReceiptPaperSchema.optional().safeParse(paper);
    if (!parsed.success) throw new BadRequestException('Choose a supported receipt paper size');
    const kind = z
      .enum(['sales', 'digital', 'check', 'refund', 'vat'])
      .optional()
      .safeParse(requested);
    if (!kind.success || (copy !== undefined && copy !== '1'))
      throw new BadRequestException('Invalid document request.');
    const pdf =
      kind.data || copy
        ? await this.orderService.getReceiptPdf(
            id,
            session.id,
            parsed.data,
            kind.data,
            copy === '1',
          )
        : await this.orderService.getReceiptPdf(id, session.id, parsed.data);
    reply
      .type('application/pdf')
      .header('Content-Disposition', `attachment; filename="${pdf.fileName}"`)
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .send(Buffer.from(pdf.bytes));
  }

  /** POST /api/v1/orders/:id/cancel — cancel within grace window. */
  @Post(':id/cancel')
  @HttpCode(200)
  async cancelOrder(@GuestSession() session: GuestSessionData, @Param('id') id: string) {
    return this.orderService.cancelByGuest(id, session.id);
  }

  /** POST /api/v1/orders/:id/repeat — rebuild a cart from immutable order lines. */
  @Post(':id/repeat')
  async repeatOrder(@GuestSession() session: GuestSessionData, @Param('id') id: string) {
    return this.orderService.repeatOrder(id, session);
  }

  /** PATCH /api/v1/orders/:id/review — one guest-owned post-delivery rating. */
  @Patch(':id/review')
  async reviewOrder(
    @GuestSession() session: GuestSessionData,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(OrderReviewInputSchema)) body: OrderReviewInput,
  ) {
    return this.orderService.reviewOrder(id, session.id, body);
  }

  /** POST /api/v1/orders/:id/tip — tip after delivery (FR-PA-006). */
  @Post(':id/tip')
  @HttpCode(200)
  async addTip(
    @GuestSession() session: GuestSessionData,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(AddTipInputSchema)) body: AddTipInput,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.orderService.addTip(
      id,
      body.amountMinor,
      session.id,
      this.idempotencyKey(idempotencyKey),
    );
  }

  /** GET /api/v1/orders — list guest's orders. */
  @Get()
  async listOrders(@GuestSession() session: GuestSessionData) {
    return this.orderService.listBySession(session.id);
  }

  private idempotencyKey(value?: string) {
    const parsed = IdempotencyKeySchema.safeParse(value);
    if (!parsed.success) {
      throw new BadRequestException({
        error: {
          code: 'IDEMPOTENCY_KEY_REQUIRED',
          message: 'A valid Idempotency-Key header is required',
        },
      });
    }
    return parsed.data;
  }
}
