import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class MenuService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
  ) {}

  /**
   * GET /menu — returns the outlet's menu resolved to guest language + active daypart.
   * Excludes 86'd items and respects allergen/dietary filters (FR-CM-001..005).
   */
  async getOutletMenu(
    outletId: string,
    language: string = 'en',
    filterAllergens?: string[],
    dietaryFilter?: string[],
  ) {
    const outlet = await this.prisma.outlet.findUnique({ where: { id: outletId } });
    if (!outlet)
      throw new NotFoundException({
        error: { code: 'OUTLET_NOT_FOUND', message: 'Outlet not found' },
      });

    if (!outlet.isAcceptingOrders) {
      return {
        outletId,
        language,
        daypart: this.resolveActiveDaypart(outlet.daypartConfig),
        paused: true,
        pausedReason: outlet.pausedReason ?? 'Ordering is temporarily paused',
        items: [],
      };
    }

    // Get all outlet menu items with their menu items, translations, modifiers, and 86 status
    const outletMenuItems = await this.prisma.outletMenuItem.findMany({
      where: {
        outletId,
        isAvailable: true,
      },
      include: {
        menuItem: {
          include: {
            translations: { where: { language, status: 'approved' } },
            modifierGroups: { include: { options: true } },
          },
        },
        availability86s: {
          where: {
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          },
        },
      },
      orderBy: { sortOrder: 'asc' },
    });

    // Filter out 86'd items (FR-CM-003)
    let items = outletMenuItems.filter((omi) => omi.availability86s.length === 0);

    // Filter by allergens (FR-CM-005) — exclude items containing declared allergens
    if (filterAllergens && filterAllergens.length > 0) {
      items = items.filter((omi) => {
        const itemAllergens = omi.menuItem.allergenTags;
        return !filterAllergens.some((a) => itemAllergens.includes(a));
      });
    }

    // Filter by dietary tags (FR-CM-005)
    if (dietaryFilter && dietaryFilter.length > 0) {
      items = items.filter((omi) => {
        const itemDietary = omi.menuItem.dietaryTags;
        return dietaryFilter.every((d) => itemDietary.includes(d));
      });
    }

    const daypart = this.resolveActiveDaypart(outlet.daypartConfig);

    return {
      outletId,
      language,
      daypart,
      paused: false,
      items: items.map((omi) => {
        const translation = omi.menuItem.translations[0];
        const baseName = omi.menuItem.baseNameI18n as Record<string, string>;
        const baseDesc = omi.menuItem.baseDescI18n as Record<string, string>;

        return {
          id: omi.id,
          menuItemId: omi.menuItem.id,
          name: translation?.name ?? baseName?.en ?? baseName?.[language] ?? 'Unknown',
          description: translation?.description ?? baseDesc?.en ?? baseDesc?.[language] ?? null,
          priceMinor: String(omi.priceMinor),
          currency: omi.currency,
          imageUrl: omi.menuItem.imageUrl,
          allergenTags: omi.menuItem.allergenTags,
          dietaryTags: omi.menuItem.dietaryTags,
          featured: omi.featured,
          available: true,
          daypart: [daypart],
          modifierGroups: omi.menuItem.modifierGroups.map((mg) => ({
            id: mg.id,
            name: (mg.nameI18n as Record<string, string>)?.en ?? 'Options',
            type: mg.type,
            min: mg.min,
            max: mg.max,
            options: mg.options.map((opt) => ({
              id: opt.id,
              name: (opt.nameI18n as Record<string, string>)?.en ?? 'Option',
              priceDeltaMinor: String(opt.priceDeltaMinor),
              allergenTags: opt.allergenTags,
            })),
          })),
        };
      }),
    };
  }

  /** GET /menu/item/:id — item detail with modifiers (FR-CM-009). */
  async getMenuItemDetail(outletMenuItemId: string, language: string = 'en') {
    const item = await this.prisma.outletMenuItem.findUnique({
      where: { id: outletMenuItemId },
      include: {
        menuItem: {
          include: {
            translations: { where: { language } },
            modifierGroups: { include: { options: true } },
          },
        },
        availability86s: {
          where: {
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          },
        },
      },
    });

    if (!item) {
      throw new NotFoundException({
        error: { code: 'ITEM_NOT_FOUND', message: 'Menu item not found' },
      });
    }

    const translation = item.menuItem.translations[0];
    const baseName = item.menuItem.baseNameI18n as Record<string, string>;
    const baseDesc = item.menuItem.baseDescI18n as Record<string, string>;

    return {
      id: item.id,
      menuItemId: item.menuItem.id,
      name: translation?.name ?? baseName?.en ?? 'Unknown',
      description: translation?.description ?? baseDesc?.en ?? null,
      allergenDisclosure: translation?.allergenDisclosure ?? null,
      priceMinor: String(item.priceMinor),
      currency: item.currency,
      imageUrl: item.menuItem.imageUrl,
      allergenTags: item.menuItem.allergenTags,
      dietaryTags: item.menuItem.dietaryTags,
      is86d: item.availability86s.length > 0,
      featured: item.featured,
      modifierGroups: item.menuItem.modifierGroups.map((mg) => ({
        id: mg.id,
        name:
          (mg.nameI18n as Record<string, string>)?.[language] ??
          (mg.nameI18n as Record<string, string>)?.en ??
          'Options',
        type: mg.type,
        min: mg.min,
        max: mg.max,
        options: mg.options.map((opt) => ({
          id: opt.id,
          name:
            (opt.nameI18n as Record<string, string>)?.[language] ??
            (opt.nameI18n as Record<string, string>)?.en ??
            'Option',
          priceDeltaMinor: String(opt.priceDeltaMinor),
          allergenTags: opt.allergenTags,
        })),
      })),
    };
  }

  /** Resolve the active daypart from outlet config + property timezone. */
  private resolveActiveDaypart(daypartConfig: unknown): string {
    const now = new Date();
    const hour = now.getHours(); // In production, use property timezone

    if (!daypartConfig || typeof daypartConfig !== 'object') return 'all_day';

    // Simple daypart logic based on hour of day
    if (hour >= 6 && hour < 11) return 'breakfast';
    if (hour >= 11 && hour < 15) return 'lunch';
    if (hour >= 15 && hour < 22) return 'dinner';
    if (hour >= 22 || hour < 6) return 'late_night';
    return 'all_day';
  }
}
