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
  UseGuards,
  Res,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { OrderService } from './order.service.js';
import {
  AddTipInputSchema,
  IdempotencyKeySchema,
  OrderReviewInputSchema,
  PlaceOrderInputSchema,
} from '@hotelqr/contracts';
import type { AddTipInput, OrderReviewInput, PlaceOrderInput } from '@hotelqr/contracts';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { GuestSession } from '../common/decorators/request.decorators.js';
import type { GuestSessionData } from '../common/decorators/request.decorators.js';
import { GuestSessionGuard } from '../auth/guards/guest-session.guard.js';
import { PaymentService } from '../payment/payment.service.js';

@Controller('api/v1/orders')
@UseGuards(GuestSessionGuard)
export class OrderController {
  constructor(
    private readonly orderService: OrderService,
    private readonly payments: PaymentService,
  ) {}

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
    return this.orderService.getReceipt(id, session.id);
  }

  /** GET /api/v1/orders/:id/receipt.pdf — printable/downloadable receipt. */
  @Get(':id/receipt.pdf')
  async getReceiptPdf(
    @GuestSession() session: GuestSessionData,
    @Param('id') id: string,
    @Res() reply: FastifyReply,
  ) {
    const pdf = await this.orderService.getReceiptPdf(id, session.id);
    reply
      .type('application/pdf')
      .header('Content-Disposition', `attachment; filename="${pdf.fileName}"`)
      .header('Cache-Control', 'private, no-store')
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
    const order = await this.orderService.addTip(
      id,
      body.amountMinor,
      session.id,
      this.idempotencyKey(idempotencyKey),
    );
    await this.payments.captureAuthorisedForOrder(id, 'tip_after_delivery');
    return order;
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
