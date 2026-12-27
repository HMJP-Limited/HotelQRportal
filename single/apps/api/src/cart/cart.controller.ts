import {
  Controller,
  Get,
  Post,
  Patch,
  Put,
  Delete,
  Body,
  Param,
  HttpCode,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { CartService } from './cart.service.js';
import {
  CartItemInputSchema,
  UpdateCartItemInputSchema,
  PromoCodeSchema,
} from '@hotelqr/contracts';
import type { CartItemInput, UpdateCartItemInput } from '@hotelqr/contracts';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { GuestSession } from '../common/decorators/request.decorators.js';
import type { GuestSessionData } from '../common/decorators/request.decorators.js';
import { GuestSessionGuard } from '../auth/guards/guest-session.guard.js';

@Controller('api/v1/cart')
@UseGuards(GuestSessionGuard)
export class CartController {
  constructor(private readonly cartService: CartService) {}

  /** GET /api/v1/cart — current cart + price breakdown (FR-CO-003). */
  @Get()
  async getCart(@GuestSession() session: GuestSessionData) {
    return this.cartService.getOrCreateCart(session.id, session.outletId);
  }

  @Put('promotion')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  async setPromotion(
    @GuestSession() session: GuestSessionData,
    @Body(new ZodValidationPipe(z.strictObject({ code: PromoCodeSchema.nullable() })))
    body: { code: string | null },
  ) {
    return this.cartService.applyPromoCode(session.id, session.outletId, body.code);
  }

  /** POST /api/v1/cart/items — add item + modifiers + notes (FR-CO-001). */
  @Post('items')
  async addItem(
    @GuestSession() session: GuestSessionData,
    @Body(new ZodValidationPipe(CartItemInputSchema)) body: CartItemInput,
  ) {
    return this.cartService.addItem(session.id, session.outletId, body);
  }

  /** PATCH /api/v1/cart/items/:itemId — update quantity/notes/modifiers. */
  @Patch('items/:itemId')
  async updateItem(
    @GuestSession() session: GuestSessionData,
    @Param('itemId') itemId: string,
    @Body(new ZodValidationPipe(UpdateCartItemInputSchema)) body: UpdateCartItemInput,
  ) {
    return this.cartService.updateItem(session.id, itemId, body);
  }

  /** DELETE /api/v1/cart/items/:itemId — remove line. */
  @Delete('items/:itemId')
  async removeItem(@GuestSession() session: GuestSessionData, @Param('itemId') itemId: string) {
    return this.cartService.removeItem(session.id, itemId);
  }

  /** POST /api/v1/cart/validate — validate against current menu state (FR-CO-005). */
  @Post('validate')
  @HttpCode(200)
  async validateCart(@GuestSession() session: GuestSessionData) {
    return this.cartService.validateCart(session.id);
  }

  /** DELETE /api/v1/cart — clear. */
  @Delete()
  @HttpCode(204)
  async clearCart(@GuestSession() session: GuestSessionData) {
    await this.cartService.clearCart(session.id);
  }
}
