import { Injectable, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PricingService } from './pricing.service.js';
import type { CartItemInput } from '@hotelqr/contracts';

@Injectable()
export class CartService {
  private readonly logger = new Logger(CartService.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly pricing: PricingService,
  ) {}

  /** Get or create the active cart for a guest session (FR-GS-005: one cart per session). */
  async getOrCreateCart(guestSessionId: string, outletId: string) {
    let cart = await this.prisma.cart.findFirst({
      where: { guestSessionId, status: 'open' },
      include: { items: true },
    });

    if (!cart) {
      cart = await this.prisma.cart.create({
        data: { guestSessionId, outletId, status: 'open' },
        include: { items: true },
      });
    }

    return this.formatCartResponse(cart);
  }

  /** POST /cart/items — add item with modifiers + notes (FR-CO-001). */
  async addItem(guestSessionId: string, outletId: string, input: CartItemInput) {
    const cart = await this.ensureOpenCart(guestSessionId, outletId);

    // Resolve the outlet menu item + check availability
    const outletMenuItem = await this.prisma.outletMenuItem.findFirst({
      where: { id: input.outletMenuItemId, outletId },
      include: {
        menuItem: { include: { modifierGroups: { include: { options: true } } } },
        availability86s: {
          where: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        },
      },
    });

    if (!outletMenuItem || !outletMenuItem.isAvailable) {
      throw new NotFoundException({
        error: { code: 'ITEM_NOT_AVAILABLE', message: 'Item is not available' },
      });
    }

    if (outletMenuItem.availability86s.length > 0) {
      throw new BadRequestException({
        error: { code: 'ITEM_86D', message: 'Item is currently sold out' },
      });
    }

    // Validate modifiers
    const modifierDeltas: number[] = [];
    for (const mod of input.selectedModifiers) {
      const group = outletMenuItem.menuItem.modifierGroups.find((g) => g.id === mod.groupId);
      if (!group) {
        throw new BadRequestException({
          error: { code: 'INVALID_MODIFIER', message: `Modifier group ${mod.groupId} not found` },
        });
      }
      const option = group.options.find((o) => o.id === mod.optionId);
      if (!option) {
        throw new BadRequestException({
          error: {
            code: 'INVALID_OPTION',
            message: `Option ${mod.optionId} not found in group ${mod.groupId}`,
          },
        });
      }
      modifierDeltas.push(option.priceDeltaMinor * mod.qty);
    }

    // Compute line price
    const { unitPriceMinor, linePriceMinor } = this.pricing.computeLinePrice(
      outletMenuItem.priceMinor,
      input.quantity,
      modifierDeltas,
    );

    await this.prisma.cartItem.create({
      data: {
        cartId: cart.id,
        outletMenuItemId: input.outletMenuItemId,
        quantity: input.quantity,
        selectedModifiers: input.selectedModifiers as any,
        notes: input.notes,
        unitPriceMinor,
        linePriceMinor,
      },
    });

    return this.getCartResponse(cart.id);
  }

  /** PATCH /cart/items/:itemId — update quantity, notes, or modifiers. */
  async updateItem(
    guestSessionId: string,
    itemId: string,
    updates: { quantity?: number; notes?: string; selectedModifiers?: any[] },
  ) {
    const cartItem = await this.prisma.cartItem.findUnique({
      where: { id: itemId },
      include: { cart: true },
    });

    if (!cartItem || cartItem.cart.guestSessionId !== guestSessionId) {
      throw new NotFoundException({
        error: { code: 'ITEM_NOT_FOUND', message: 'Cart item not found' },
      });
    }

    const updateData: Record<string, unknown> = {};

    if (updates.quantity !== undefined) {
      updateData.quantity = updates.quantity;
      updateData.linePriceMinor = cartItem.unitPriceMinor * updates.quantity;
    }
    if (updates.notes !== undefined) {
      updateData.notes = updates.notes;
    }

    await this.prisma.cartItem.update({
      where: { id: itemId },
      data: updateData,
    });

    return this.getCartResponse(cartItem.cartId);
  }

  /** DELETE /cart/items/:itemId — remove a line from the cart. */
  async removeItem(guestSessionId: string, itemId: string) {
    const cartItem = await this.prisma.cartItem.findUnique({
      where: { id: itemId },
      include: { cart: true },
    });

    if (!cartItem || cartItem.cart.guestSessionId !== guestSessionId) {
      throw new NotFoundException({
        error: { code: 'ITEM_NOT_FOUND', message: 'Cart item not found' },
      });
    }

    await this.prisma.cartItem.delete({ where: { id: itemId } });
    return this.getCartResponse(cartItem.cartId);
  }

  /** DELETE /cart — clear the entire cart. */
  async clearCart(guestSessionId: string) {
    const cart = await this.prisma.cart.findFirst({
      where: { guestSessionId, status: 'open' },
    });

    if (cart) {
      await this.prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
    }
  }

  /** POST /cart/validate — validate against current menu state (FR-CO-005). */
  async validateCart(guestSessionId: string) {
    const cart = await this.prisma.cart.findFirst({
      where: { guestSessionId, status: 'open' },
      include: { items: true },
    });

    if (!cart || cart.items.length === 0) {
      return { valid: false, errors: [{ code: 'EMPTY_CART', message: 'Cart is empty' }] };
    }

    const errors: { code: string; message: string; itemId?: string }[] = [];

    for (const item of cart.items) {
      const omi = await this.prisma.outletMenuItem.findUnique({
        where: { id: item.outletMenuItemId },
        include: {
          availability86s: {
            where: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
          },
        },
      });

      if (!omi || !omi.isAvailable) {
        errors.push({
          code: 'ITEM_UNAVAILABLE',
          message: 'Item is no longer available',
          itemId: item.id,
        });
      } else if (omi.availability86s.length > 0) {
        errors.push({ code: 'ITEM_86D', message: 'Item is sold out', itemId: item.id });
      } else if (omi.priceMinor !== item.unitPriceMinor) {
        errors.push({ code: 'PRICE_CHANGED', message: 'Item price has changed', itemId: item.id });
      }
    }

    return { valid: errors.length === 0, errors };
  }

  private async ensureOpenCart(guestSessionId: string, outletId: string) {
    let cart = await this.prisma.cart.findFirst({
      where: { guestSessionId, status: 'open' },
    });

    if (!cart) {
      cart = await this.prisma.cart.create({
        data: { guestSessionId, outletId, status: 'open' },
      });
    }

    return cart;
  }

  private async getCartResponse(cartId: string) {
    const cart = await this.prisma.cart.findUnique({
      where: { id: cartId },
      include: { items: true },
    });

    if (!cart)
      throw new NotFoundException({ error: { code: 'CART_NOT_FOUND', message: 'Cart not found' } });
    return this.formatCartResponse(cart);
  }

  private formatCartResponse(cart: { id: string; items: any[] }) {
    const lines = (cart.items || []).map((item: any) => ({
      id: item.id,
      outletMenuItemId: item.outletMenuItemId,
      quantity: item.quantity,
      selectedModifiers: item.selectedModifiers,
      notes: item.notes,
      unitPriceMinor: String(item.unitPriceMinor),
      linePriceMinor: String(item.linePriceMinor),
      allergenConflictWarnings: [],
    }));

    const totals = this.pricing.computeTotals(
      (cart.items || []).map((i: any) => ({ linePriceMinor: i.linePriceMinor })),
    );

    return {
      cartId: cart.id,
      items: lines,
      totals,
    };
  }
}
