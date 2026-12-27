import { quotePromotion } from '../promotion/campaigns.js';
import { resolveCharge } from '@hotelqr/contracts';
import { menuSection, hotelService } from '../menu/menu.service.js';
import { canSellProduct, availableStock, loadSupply } from '../catalog/catalog-inventory.js';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import type {
  CartItemInput,
  GuestDietaryPreferences,
  SelectedModifier,
  UpdateCartItemInput,
} from '@hotelqr/contracts';
import { parseItemDayparts, resolveOutletDaypartWindow } from '../menu/daypart.js';
import { effectivePriceMinor } from '../menu/promotion.js';
import { PricingService, roomPricingOutlets } from './pricing.service.js';

type CartValidationError = { code: string; message: string; itemId?: string };

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly pricing: PricingService,
  ) {}

  /** Get or create the active cart for a guest session (FR-GS-005). */
  async getOrCreateCart(guestSessionId: string, outletId: string) {
    const cart = await this.ensureOpenCart(guestSessionId, outletId);
    return this.getCartResponse(cart.id);
  }

  async applyPromoCode(guestSessionId: string, outletId: string, promoCode: string | null) {
    const cart = await this.ensureOpenCart(guestSessionId, outletId);
    const updated = await this.prisma.cart.updateMany({
      where: { id: cart.id, guestSessionId, status: 'open' },
      data: { promoCode },
    });
    if (!updated.count) throw new ConflictException('This cart has already been placed.');
    return this.getCartResponse(cart.id);
  }

  /** Add an item only after modifier and allergen safety validation (FR-CO-001/002). */
  async addItem(guestSessionId: string, outletId: string, input: CartItemInput) {
    const cart = await this.ensureOpenCart(guestSessionId, outletId);
    const menuItem = await this.resolveMenuItem(outletId, input.outletMenuItemId);
    this.assertAvailable(menuItem);
    await this.checkQuantity(menuItem, cart.id, input.quantity);

    const preferences = await this.getPreferences(guestSessionId);
    const selection = this.validateSelection(
      menuItem,
      input.selectedModifiers,
      preferences,
      input.allergenAcknowledgements,
    );
    this.requireAllergenAcknowledgement(selection.missingAcknowledgements);

    const price = this.pricing.computeLinePrice(
      effectivePriceMinor(menuItem, menuItem.outlet.property.timeZone),
      input.quantity,
      selection.modifierDeltas,
    );

    await this.prisma.cartItem.create({
      data: {
        cartId: cart.id,
        outletMenuItemId: input.outletMenuItemId,
        quantity: input.quantity,
        selectedModifiers: input.selectedModifiers as Prisma.InputJsonValue,
        notes: input.notes,
        unitPriceMinor: price.unitPriceMinor,
        linePriceMinor: price.linePriceMinor,
        allergenWarnings: selection.conflicts,
        allergenAcknowledgements: selection.acknowledgements,
      },
    });

    return this.getCartResponse(cart.id);
  }

  /** Revalidate and reprice every mutable cart field (FR-CO-001/002). */
  async updateItem(guestSessionId: string, itemId: string, updates: UpdateCartItemInput) {
    const cartItem = await this.prisma.cartItem.findUnique({
      where: { id: itemId },
      include: { cart: true },
    });
    if (
      !cartItem ||
      cartItem.cart.guestSessionId !== guestSessionId ||
      cartItem.cart.status !== 'open'
    ) {
      return this.itemNotFound();
    }

    const quantity = updates.quantity ?? cartItem.quantity;
    const selectedModifiers =
      updates.selectedModifiers ?? (cartItem.selectedModifiers as SelectedModifier[]);
    const acknowledgements = updates.allergenAcknowledgements ?? cartItem.allergenAcknowledgements;
    const menuItem = await this.resolveMenuItem(cartItem.cart.outletId, cartItem.outletMenuItemId);
    this.assertAvailable(menuItem);
    await this.checkQuantity(menuItem, cartItem.cartId, quantity, itemId);

    const selection = this.validateSelection(
      menuItem,
      selectedModifiers,
      await this.getPreferences(guestSessionId),
      acknowledgements,
    );
    this.requireAllergenAcknowledgement(selection.missingAcknowledgements);
    const price = this.pricing.computeLinePrice(
      effectivePriceMinor(menuItem, menuItem.outlet.property.timeZone),
      quantity,
      selection.modifierDeltas,
    );

    await this.prisma.cartItem.update({
      where: { id: itemId },
      data: {
        quantity,
        selectedModifiers: selectedModifiers as Prisma.InputJsonValue,
        ...(updates.notes !== undefined ? { notes: updates.notes } : {}),
        unitPriceMinor: price.unitPriceMinor,
        linePriceMinor: price.linePriceMinor,
        allergenWarnings: selection.conflicts,
        allergenAcknowledgements: selection.acknowledgements,
      },
    });

    return this.getCartResponse(cartItem.cartId);
  }

  async removeItem(guestSessionId: string, itemId: string) {
    const cartItem = await this.prisma.cartItem.findUnique({
      where: { id: itemId },
      include: { cart: true },
    });
    if (
      !cartItem ||
      cartItem.cart.guestSessionId !== guestSessionId ||
      cartItem.cart.status !== 'open'
    ) {
      return this.itemNotFound();
    }

    await this.prisma.cartItem.delete({ where: { id: itemId } });
    return this.getCartResponse(cartItem.cartId);
  }

  async clearCart(guestSessionId: string) {
    const cart = await this.prisma.cart.findFirst({
      where: { guestSessionId, status: 'open' },
    });
    if (cart)
      await this.prisma.$transaction([
        this.prisma.cartItem.deleteMany({ where: { cartId: cart.id } }),
        this.prisma.cart.updateMany({
          where: { id: cart.id, status: 'open' },
          data: { promoCode: null },
        }),
      ]);
  }

  /** Validate price, modifiers, allergens, sold-out state, daypart and order limits. */
  async validateCart(guestSessionId: string, at = new Date()) {
    const cart = await this.prisma.cart.findFirst({
      where: { guestSessionId, status: 'open' },
      include: { items: true, outlet: { include: { property: true } } },
    });
    if (!cart || cart.items.length === 0) {
      return {
        valid: false,
        errors: [{ code: 'EMPTY_CART', message: 'Cart is empty' }],
        requiredAllergenAcknowledgements: [],
      };
    }

    const errors: CartValidationError[] = [];
    const requiredAllergenAcknowledgements: { itemId: string; allergens: string[] }[] = [];
    const preferences = await this.getPreferences(guestSessionId);
    const activeWindow = resolveOutletDaypartWindow(cart.outlet, cart.outlet.property.timeZone, at);
    const activeDaypart = activeWindow?.daypart ?? 'all_day';

    const shortages = await loadSupply(
      this.prisma,
      cart.outlet.propertyId,
      cart.outletId,
      cart.items.map((i) => ({ id: i.outletMenuItemId })),
      cart.items,
    );
    for (const item of cart.items) {
      const menuItem = await this.findMenuItem(cart.outletId, item.outletMenuItemId, at);
      if (
        !menuItem ||
        !menuItem.isAvailable ||
        !canSellProduct(menuItem.menuItem, menuItem.outletId)
      ) {
        errors.push({
          code: 'ITEM_UNAVAILABLE',
          message: 'Item is no longer available',
          itemId: item.id,
        });
        continue;
      }
      if (availableStock(menuItem.menuItem, menuItem) === 0)
        throw new BadRequestException({
          error: { code: 'INSUFFICIENT_STOCK', message: 'Out of stock' },
        });
      if (menuItem.availability86s.length > 0) {
        errors.push({ code: 'ITEM_86D', message: 'Item is sold out', itemId: item.id });
        continue;
      }
      const available = availableStock(menuItem.menuItem, menuItem);
      const quantityInCart = cart.items
        .filter((line) => line.outletMenuItemId === item.outletMenuItemId)
        .reduce((sum, line) => sum + line.quantity, 0);
      if (shortages.has(menuItem.id) || (available !== null && quantityInCart > available))
        errors.push({
          code: 'INSUFFICIENT_STOCK',
          message: 'Out of stock for this quantity',
          itemId: item.id,
        });
      const windows = parseItemDayparts(menuItem.availabilityWindows);
      if (!windows.includes('all_day') && !windows.includes(activeDaypart)) {
        errors.push({
          code: 'DAYPART_UNAVAILABLE',
          message: `Item is unavailable during ${activeDaypart}`,
          itemId: item.id,
        });
      }

      try {
        const selection = this.validateSelection(
          menuItem,
          item.selectedModifiers as SelectedModifier[],
          preferences,
          item.allergenAcknowledgements,
        );
        const expected = this.pricing.computeLinePrice(
          effectivePriceMinor(menuItem, menuItem.outlet.property.timeZone, at),
          item.quantity,
          selection.modifierDeltas,
        );
        if (
          expected.unitPriceMinor !== item.unitPriceMinor ||
          expected.linePriceMinor !== item.linePriceMinor
        ) {
          errors.push({
            code: 'PRICE_CHANGED',
            message: 'Item or modifier price has changed',
            itemId: item.id,
          });
        }
        if (selection.missingAcknowledgements.length > 0) {
          errors.push({
            code: 'ALLERGEN_ACK_REQUIRED',
            message: 'Explicit allergen acknowledgement is required',
            itemId: item.id,
          });
          requiredAllergenAcknowledgements.push({
            itemId: item.id,
            allergens: selection.missingAcknowledgements,
          });
        }
      } catch (error) {
        if (!(error instanceof BadRequestException)) throw error;
        errors.push({
          code: 'INVALID_MODIFIER',
          message: 'A selected modifier is no longer valid',
          itemId: item.id,
        });
      }
    }

    const subtotal = errors.length
      ? cart.items.reduce((sum, item) => sum + item.linePriceMinor, 0)
      : Number((await this.getCartResponse(cart.id, at)).totals.itemsSubtotal);
    const minOrder = activeWindow?.minOrderAmount ?? cart.outlet.minOrderAmount;
    const maxOrder = activeWindow?.maxOrderAmount ?? cart.outlet.maxOrderAmount;
    if (minOrder !== null && minOrder !== undefined && subtotal < minOrder) {
      errors.push({ code: 'MIN_ORDER', message: `Minimum order is ${minOrder} minor units` });
    }
    if (maxOrder !== null && maxOrder !== undefined && subtotal > maxOrder) {
      errors.push({ code: 'MAX_ORDER', message: `Maximum order is ${maxOrder} minor units` });
    }

    return {
      valid: errors.length === 0,
      errors,
      requiredAllergenAcknowledgements,
    };
  }

  private async ensureOpenCart(guestSessionId: string, outletId: string) {
    const existing = await this.prisma.cart.findFirst({
      where: { guestSessionId, status: 'open' },
    });
    if (existing) {
      if (existing.outletId !== outletId) this.invalidOutlet();
      return existing;
    }

    try {
      return await this.prisma.cart.create({
        data: { guestSessionId, outletId, status: 'open' },
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
        throw error;
      }
      const raced = await this.prisma.cart.findFirst({
        where: { guestSessionId, status: 'open' },
      });
      if (!raced || raced.outletId !== outletId) this.invalidOutlet();
      return raced;
    }
  }

  private async getCartResponse(cartId: string, fulfilmentAt = new Date()) {
    const cart = await this.prisma.cart.findUnique({
      where: { id: cartId },
      include: {
        items: {
          orderBy: { id: 'asc' },
          include: {
            outletMenuItem: {
              include: {
                promotions: true,
                menuItem: {
                  include: {
                    category: true,
                    modifierGroups: { include: { options: true } },
                    translations: {
                      where: { status: 'approved' },
                      orderBy: { version: 'desc' },
                    },
                  },
                },
              },
            },
          },
        },
        guestSession: { select: { deviceLanguage: true, roomId: true, orderChannel: true } },
        outlet: { include: { property: { include: { outlets: roomPricingOutlets } } } },
      },
    });
    if (!cart) {
      throw new NotFoundException({
        error: { code: 'CART_NOT_FOUND', message: 'Cart not found' },
      });
    }

    const basePolicy = this.pricing.policyFrom(
      cart.outlet.property,
      cart.outletId,
      !!cart.guestSession.roomId,
    );
    const policy = resolveCharge(
      basePolicy,
      cart.items.map(({ outletMenuItem: { menuItem: m } }) => ({
        menuSection: hotelService(m.sourceData) ? 'services' : menuSection(m),
        categoryId: m.categoryId,
      })),
      1,
    );
    const channel = cart.guestSession.orderChannel === 'guest_app' ? 'guest_app' : 'guest_qr';
    const promo = await quotePromotion(
      this.prisma,
      {
        propertyId: cart.outlet.propertyId,
        outletId: cart.outletId,
        timeZone: cart.outlet.property.timeZone,
        channel,
        code: cart.promoCode,
        at: new Date(),
      },
      cart.items.map((item) => {
        const binding = item.outletMenuItem;
        const special = effectivePriceMinor(binding, cart.outlet.property.timeZone, fulfilmentAt);
        return {
          menuItemId: binding.menuItemId,
          section: hotelService(binding.menuItem.sourceData)
            ? 'services'
            : menuSection(binding.menuItem),
          listMinor:
            item.linePriceMinor + Math.max(0, binding.priceMinor - special) * item.quantity,
          saleMinor: item.linePriceMinor,
        };
      }),
    );
    return {
      ...(promo.winner && { promotion: promo.winner.detail }),
      ...(promo.code && { promoCode: promo.code }),
      serviceChargeBasis:
        policy.fixedChargeMinor !== undefined
          ? {
              type: 'fixed' as const,
              minor: String(policy.fixedChargeMinor),
              ...(policy.unitRate && policy.fixedChargeMinor ? { unit: policy.unitRate.type } : {}),
            }
          : {
              type: 'percent' as const,
              percent: Number((Number(policy.serviceChargeRate) * 100).toFixed(6)),
            },
      cartId: cart.id,
      currency: cart.outlet.property.baseCurrency,
      items: cart.items.map((item, index) => ({
        id: item.id,
        imageUrl: item.outletMenuItem.menuItem.imageUrl,
        name:
          translatedName(
            item.outletMenuItem.menuItem.translations,
            cart.guestSession.deviceLanguage,
          ) ??
          localisedName(
            item.outletMenuItem.menuItem.baseNameI18n,
            cart.guestSession.deviceLanguage,
          ),
        outletMenuItemId: item.outletMenuItemId,
        quantity: item.quantity,
        selectedModifiers: item.selectedModifiers,
        allergenTags:
          cart.outlet.property.allergensEnabled === false
            ? []
            : item.outletMenuItem.menuItem.allergenTags,
        allergenDisclosure:
          cart.outlet.property.allergensEnabled === false
            ? null
            : translatedDisclosure(
                item.outletMenuItem.menuItem.translations,
                cart.guestSession.deviceLanguage,
              ),
        modifierGroups: item.outletMenuItem.menuItem.modifierGroups.map((group) => ({
          id: group.id,
          name: localisedName(group.nameI18n, cart.guestSession.deviceLanguage),
          type: group.type,
          min: group.min,
          max: group.max,
          options: group.options.map((option) => ({
            id: option.id,
            name: localisedName(option.nameI18n, cart.guestSession.deviceLanguage),
            priceDeltaMinor: String(option.priceDeltaMinor),
            allergenTags:
              cart.outlet.property.allergensEnabled === false ? [] : option.allergenTags,
          })),
        })),
        notes: item.notes,
        allergenAcknowledgements:
          cart.outlet.property.allergensEnabled === false ? [] : item.allergenAcknowledgements,
        unitPriceMinor: String(item.unitPriceMinor),
        linePriceMinor: String(promo.prices[index]),
        allergenConflictWarnings:
          cart.outlet.property.allergensEnabled === false ? [] : item.allergenWarnings,
      })),
      totals: this.pricing.computeTotals(
        promo.prices.map((linePriceMinor) => ({ linePriceMinor })),
        policy,
      ),
    };
  }

  private async resolveMenuItem(outletId: string, outletMenuItemId: string) {
    const item = await this.findMenuItem(outletId, outletMenuItemId);
    if (!item) {
      throw new NotFoundException({
        error: { code: 'ITEM_NOT_AVAILABLE', message: 'Item is not available' },
      });
    }
    await loadSupply(this.prisma, item.outlet?.propertyId, outletId, [item]);
    return item;
  }

  private findMenuItem(outletId: string, outletMenuItemId: string, at = new Date()) {
    return this.prisma.outletMenuItem.findFirst({
      where: { id: outletMenuItemId, outletId },
      include: {
        outlet: { include: { property: true } },
        menuItem: {
          include: { stockBalances: true, modifierGroups: { include: { options: true } } },
        },
        availability86s: {
          where: { OR: [{ expiresAt: null }, { expiresAt: { gt: at } }] },
        },
        promotions: true,
      },
    });
  }

  private async checkQuantity(
    item: NonNullable<Awaited<ReturnType<CartService['findMenuItem']>>>,
    cartId: string,
    quantity: number,
    except?: string,
  ) {
    const free = availableStock(item.menuItem, item);
    if (free === null) return;
    const other = await this.prisma.cartItem.aggregate({
      where: { cartId, outletMenuItemId: item.id, ...(except ? { id: { not: except } } : {}) },
      _sum: { quantity: true },
    });
    if (quantity + (other._sum.quantity ?? 0) > free)
      throw new BadRequestException({
        error: { code: 'INSUFFICIENT_STOCK', message: 'Out of stock for this quantity' },
      });
  }

  private assertAvailable(menuItem: Awaited<ReturnType<CartService['findMenuItem']>>) {
    if (
      !menuItem ||
      !menuItem.isAvailable ||
      !canSellProduct(menuItem.menuItem, menuItem.outletId)
    ) {
      throw new NotFoundException({
        error: { code: 'ITEM_NOT_AVAILABLE', message: 'Item is not available' },
      });
    }
    if (availableStock(menuItem.menuItem, menuItem) === 0)
      throw new BadRequestException({
        error: { code: 'INSUFFICIENT_STOCK', message: 'Out of stock' },
      });
    if (menuItem.availability86s.length > 0) {
      throw new BadRequestException({
        error: { code: 'ITEM_86D', message: 'Item is currently sold out' },
      });
    }
    const activeDaypart =
      resolveOutletDaypartWindow(menuItem.outlet, menuItem.outlet.property.timeZone)?.daypart ??
      'all_day';
    const windows = parseItemDayparts(menuItem.availabilityWindows);
    if (!windows.includes('all_day') && !windows.includes(activeDaypart)) {
      throw new BadRequestException({
        error: {
          code: 'DAYPART_UNAVAILABLE',
          message: `Item is unavailable during ${activeDaypart}`,
        },
      });
    }
  }

  private validateSelection(
    menuItem: NonNullable<Awaited<ReturnType<CartService['findMenuItem']>>>,
    selectedModifiers: SelectedModifier[],
    preferences: GuestDietaryPreferences,
    acknowledgements: string[],
  ) {
    const modifierDeltas: number[] = [];
    const selectedAllergens = new Set(menuItem.menuItem.allergenTags);
    const counts = new Map<string, number>();
    const optionKeys = new Set<string>();

    for (const selected of selectedModifiers) {
      const group = menuItem.menuItem.modifierGroups.find((entry) => entry.id === selected.groupId);
      const option = group?.options.find((entry) => entry.id === selected.optionId);
      if (!group || !option) this.invalidModifier('Selected modifier does not belong to this item');
      const key = `${selected.groupId}:${selected.optionId}`;
      if (optionKeys.has(key)) this.invalidModifier('Duplicate modifier option');
      optionKeys.add(key);
      counts.set(group.id, (counts.get(group.id) ?? 0) + selected.qty);
      modifierDeltas.push(option.priceDeltaMinor * selected.qty);
      option.allergenTags.forEach((tag) => selectedAllergens.add(tag));
    }

    for (const group of menuItem.menuItem.modifierGroups) {
      const count = counts.get(group.id) ?? 0;
      const max = group.type === 'single' ? Math.min(group.max ?? 1, 1) : group.max;
      if (count < group.min || (max !== null && max !== undefined && count > max)) {
        this.invalidModifier(
          `Modifier group selection must be between ${group.min} and ${max ?? 'any'}`,
        );
      }
    }

    const conflicts = [...selectedAllergens]
      .filter(
        (tag) =>
          menuItem.outlet.property.allergensEnabled !== false &&
          preferences.allergenExclusions.includes(tag as never),
      )
      .sort();
    const acknowledgementSet = new Set(acknowledgements);
    const accepted = conflicts.filter((tag) => acknowledgementSet.has(tag));
    const missingAcknowledgements = conflicts.filter((tag) => !acknowledgementSet.has(tag));
    return { modifierDeltas, conflicts, acknowledgements: accepted, missingAcknowledgements };
  }

  private async getPreferences(guestSessionId: string): Promise<GuestDietaryPreferences> {
    const session = await this.prisma.guestSession.findUnique({
      where: { id: guestSessionId },
      select: { dietaryPref: true },
    });
    const value = session?.dietaryPref as Partial<GuestDietaryPreferences> | null;
    return {
      allergenExclusions: Array.isArray(value?.allergenExclusions) ? value.allergenExclusions : [],
      dietaryRequirements: Array.isArray(value?.dietaryRequirements)
        ? value.dietaryRequirements
        : [],
    };
  }

  private requireAllergenAcknowledgement(missing: string[]) {
    if (missing.length === 0) return;
    throw new ConflictException({
      error: {
        code: 'ALLERGEN_ACK_REQUIRED',
        message: 'This selection conflicts with your declared allergen exclusions',
        details: { conflicts: missing },
      },
    });
  }

  private invalidModifier(message: string): never {
    throw new BadRequestException({ error: { code: 'INVALID_MODIFIER', message } });
  }

  private itemNotFound(): never {
    throw new NotFoundException({
      error: { code: 'ITEM_NOT_FOUND', message: 'Cart item not found' },
    });
  }

  private invalidOutlet(): never {
    throw new BadRequestException({
      error: { code: 'CART_OUTLET_MISMATCH', message: 'Cart is bound to another outlet' },
    });
  }
}

function localisedName(value: Prisma.JsonValue, language: string) {
  const names = value as Record<string, string>;
  return (
    names[language] ??
    names[language.split('-')[0] ?? ''] ??
    names.en ??
    names['en-NG'] ??
    Object.values(names)[0] ??
    'Menu item'
  );
}

function translatedName(translations: Array<{ language: string; name: string }>, language: string) {
  return (
    translations.find((translation) => translation.language === language)?.name ??
    translations.find((translation) => translation.language === language.split('-')[0])?.name ??
    translations.find((translation) => translation.language === 'en')?.name
  );
}

function translatedDisclosure(
  translations: { language: string; allergenDisclosure: string | null }[],
  language: string,
) {
  return (
    (
      translations.find((value) => value.language === language) ??
      translations.find((value) => value.language === 'en')
    )?.allergenDisclosure ?? null
  );
}
