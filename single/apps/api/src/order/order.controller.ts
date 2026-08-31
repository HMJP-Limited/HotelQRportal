import { Controller, Get, Post, Body, Param, HttpCode, Headers, UseGuards } from '@nestjs/common';
import { OrderService } from './order.service.js';
import { PlaceOrderInputSchema } from '@hotelqr/contracts';
import type { PlaceOrderInput } from '@hotelqr/contracts';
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
    return this.orderService.placeOrder(session.id, body, idempotencyKey);
  }

  /** GET /api/v1/orders/:id — order detail + status (FR-PE-001). */
  @Get(':id')
  async getOrder(@GuestSession() session: GuestSessionData, @Param('id') id: string) {
    return this.orderService.getOrder(id, session.id);
  }

  /** POST /api/v1/orders/:id/cancel — cancel within grace window. */
  @Post(':id/cancel')
  @HttpCode(200)
  async cancelOrder(@GuestSession() session: GuestSessionData, @Param('id') id: string) {
    return this.orderService.cancelByGuest(id, session.id);
  }

  /** POST /api/v1/orders/:id/tip — tip after delivery (FR-PA-006). */
  @Post(':id/tip')
  @HttpCode(200)
  async addTip(
    @GuestSession() session: GuestSessionData,
    @Param('id') id: string,
    @Body() body: { amountMinor: number },
  ) {
    return this.orderService.addTip(id, body.amountMinor, session.id);
  }

  /** GET /api/v1/orders — list guest's orders. */
  @Get()
  async listOrders(@GuestSession() session: GuestSessionData) {
    return this.orderService.listBySession(session.id);
  }
}
