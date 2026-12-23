import { barcodeMenu } from '../catalog/barcodes.js';
import { gallery } from '../catalog/gallery.js';
import { canSellProduct, availableStock, loadSupply } from '../catalog/catalog-inventory.js';
import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { productCatalogueGroup, type GuestMenuSection, type LanguageTag } from '@hotelqr/contracts';
import type { GuestSessionData } from '../common/decorators/request.decorators.js';
import { availableDayparts, parseItemDayparts, resolveOutletDaypart } from './daypart.js';
import { localisedPromotionName, resolvePromotion } from './promotion.js';
import { resolvePropertyContext } from '../common/property-context.js';

export function menuSection(item: {
  sku: string;
  sourceData: unknown;
  category: { code: string } | null;
}): GuestMenuSection {
  const group = productCatalogueGroup(item);
  return group === 'red' || (group === 'ungrouped' && item.category?.code.startsWith('tdh-red-'))
    ? 'drinks'
    : 'food';
}

@Injectable()
export class MenuService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
  ) {}

  /** Guest-bound menu resolved to language, property time zone, and active daypart. */
  async getOutletMenu(
    session: Pick<
      GuestSessionData,
      'propertyId' | 'outletId' | 'deviceLanguage' | 'displayCurrency'
    >,
    language: LanguageTag,
    filterAllergens: string[] = [],
    dietaryFilter: string[] = [],
    includeSku = false,
    includeServices = false,
  ) {
    const outlet = await this.prisma.outlet.findFirst({
      where: { id: session.outletId, propertyId: session.propertyId, status: 'active' },
      include: { property: true },
    });
    if (!outlet) {
      throw new NotFoundException({
        error: { code: 'OUTLET_NOT_FOUND', message: 'Outlet not found' },
      });
    }

    const resolvedLanguage = this.enabledLanguage(language, session.deviceLanguage);
    const languageFallbacks = this.languageFallbacks(resolvedLanguage);
    const daypart = resolveOutletDaypart(outlet, outlet.property.timeZone);
    const outletMenuItems = await this.prisma.outletMenuItem.findMany({
      where: {
        outletId: outlet.id,
        isAvailable: true,
        menuItem: { isActive: true, propertyId: outlet.propertyId },
      },
      include: {
        menuItem: {
          include: {
            category: true,
            stockBalances: true,
            translations: {
              where: { language: { in: languageFallbacks }, status: 'approved' },
              orderBy: { version: 'desc' },
            },
            modifierGroups: { include: { options: true } },
          },
        },
        availability86s: {
          where: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        },
        promotions: true,
      },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    });

    await loadSupply(this.prisma, session.propertyId, outlet.id, outletMenuItems);
    const browseable = outletMenuItems
      .filter(
        (item) =>
          (includeServices && !!hotelService(item.menuItem.sourceData)) ||
          !(item.menuItem.sourceData as { hotelService?: string } | null)?.hotelService,
      )
      .filter((item) => canSellProduct(item.menuItem, item.outletId))
      .filter((item) => item.availability86s.length === 0)
      .filter((item) => {
        const windows = parseItemDayparts(item.availabilityWindows);
        return windows.includes('all_day') || windows.includes(daypart);
      });
    const availableMenuSections = [
      ...new Set(browseable.map((item) => menuSection(item.menuItem))),
    ];
    const codes = includeSku ? await barcodeMenu(this.prisma, outlet.propertyId, browseable) : null;
    const items = browseable
      .filter(
        (item) =>
          outlet.property.allergensEnabled === false ||
          !filterAllergens.some((tag) => item.menuItem.allergenTags.includes(tag)),
      )
      .filter((item) => dietaryFilter.every((tag) => item.menuItem.dietaryTags.includes(tag)))
      .map((item) => ({
        ...(includeSku
          ? {
              sku: item.menuItem.sku,
              barcodes: codes?.get(item.menuItemId) ?? [],
              kitchenStation: item.kitchenStation,
              lowStock: (availableStock(item.menuItem, item) ?? Infinity) <= 5,
              stockBand:
                [2, 5, 10].find(
                  (limit) => (availableStock(item.menuItem, item) ?? Infinity) <= limit,
                ) ?? null,
            }
          : {}),
        ...this.formatItem(
          item,
          resolvedLanguage,
          outlet.property.timeZone,
          outlet.property.allergensEnabled !== false,
        ),
        ...(includeServices && hotelService(item.menuItem.sourceData)
          ? {
              menuSection: 'services' as const,
              serviceType: hotelService(item.menuItem.sourceData),
            }
          : {}),
      }));

    const categories = await this.prisma.menuCategory.findMany({
      where: { propertyId: outlet.propertyId, isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    });

    return {
      propertyId: outlet.propertyId,
      outletId: outlet.id,
      outletName: this.localised(outlet.nameI18n, resolvedLanguage, 'Hotel outlet'),
      outletType: outlet.type,
      language: resolvedLanguage,
      languages: this.supportedLanguages(),
      timeZone: outlet.property.timeZone,
      daypart,
      availableDayparts: availableDayparts(outlet.daypartConfig),
      paused: !outlet.isAcceptingOrders,
      pausedReason: outlet.isAcceptingOrders
        ? null
        : (outlet.pausedReason ?? 'Ordering is temporarily paused'),
      allergenPolicy: {
        standard: outlet.property.allergenStandard,
        tags: outlet.property.allergenTags,
      },
      categories: categories.map((category) => ({
        id: category.id,
        parentId: category.parentId,
        code: category.code,
        name: this.localised(category.nameI18n, resolvedLanguage, category.code),
        description: this.localised(category.descriptionI18n, resolvedLanguage, null),
        sortOrder: category.sortOrder,
      })),
      context: resolvePropertyContext(
        outlet.property,
        session.displayCurrency,
        undefined,
        outlet.id,
      ),
      availableMenuSections,
      items,
    };
  }

  /** Item detail is constrained to the outlet carried by the guest session. */
  async getMenuItemDetail(
    session: GuestSessionData,
    outletMenuItemId: string,
    language: LanguageTag,
  ) {
    const resolvedLanguage = this.enabledLanguage(language, session.deviceLanguage);
    const item = await this.prisma.outletMenuItem.findFirst({
      where: {
        id: outletMenuItemId,
        outletId: session.outletId,
        menuItem: { propertyId: session.propertyId, isActive: true },
      },
      include: {
        outlet: { include: { property: true } },
        menuItem: {
          include: {
            category: true,
            stockBalances: true,
            translations: {
              where: {
                language: { in: this.languageFallbacks(resolvedLanguage) },
                status: 'approved',
              },
              orderBy: { version: 'desc' },
            },
            modifierGroups: { include: { options: true } },
          },
        },
        availability86s: {
          where: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        },
        promotions: true,
        recommendationsFrom: {
          where: { isActive: true },
          orderBy: { sortOrder: 'asc' },
          include: {
            target: {
              include: {
                menuItem: {
                  include: {
                    stockBalances: true,
                    translations: {
                      where: {
                        language: { in: this.languageFallbacks(resolvedLanguage) },
                        status: 'approved',
                      },
                      orderBy: { version: 'desc' },
                    },
                  },
                },
                promotions: true,
                availability86s: {
                  where: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
                },
              },
            },
          },
        },
      },
    });

    if (!item || !canSellProduct(item.menuItem, session.outletId)) {
      throw new NotFoundException({
        error: { code: 'ITEM_NOT_FOUND', message: 'Menu item not found' },
      });
    }

    await loadSupply(this.prisma, item.outlet.propertyId, session.outletId, [
      item,
      ...item.recommendationsFrom.map((r) => r.target),
    ]);
    const daypart = resolveOutletDaypart(item.outlet, item.outlet.property.timeZone);
    const windows = parseItemDayparts(item.availabilityWindows);
    const recommendations = item.recommendationsFrom
      .filter((recommendation) => {
        const targetWindows = parseItemDayparts(recommendation.target.availabilityWindows);
        return (
          recommendation.target.isAvailable &&
          canSellProduct(recommendation.target.menuItem, session.outletId) &&
          availableStock(recommendation.target.menuItem, recommendation.target) !== 0 &&
          recommendation.target.availability86s.length === 0 &&
          (targetWindows.includes('all_day') || targetWindows.includes(daypart))
        );
      })
      .map((recommendation) => ({
        type: recommendation.type,
        item: this.formatRecommendation(
          recommendation.target,
          resolvedLanguage,
          item.outlet.property.timeZone,
        ),
      }));
    return {
      ...this.formatItem(
        item,
        resolvedLanguage,
        item.outlet.property.timeZone,
        item.outlet.property.allergensEnabled !== false,
      ),
      recommendations,
      available:
        item.isAvailable &&
        availableStock(item.menuItem, item) !== 0 &&
        item.availability86s.length === 0 &&
        (windows.includes('all_day') || windows.includes(daypart)),
      is86d: item.availability86s.length > 0,
      daypart: windows,
      context: resolvePropertyContext(
        item.outlet.property,
        session.displayCurrency,
        undefined,
        item.outletId,
      ),
    };
  }

  private formatItem(item: any, language: LanguageTag, timeZone: string, allergensEnabled = true) {
    const translation = this.translation(item.menuItem.translations, language);
    const promotion = resolvePromotion(
      item.promotions ?? [],
      timeZone,
      new Date(),
      item.priceMinor,
    );
    const description =
      translation?.description ?? this.localised(item.menuItem.baseDescI18n, language, null);
    const packageSize = item.menuItem.packageSize?.trim();
    const guestDescription =
      packageSize && !description?.toLowerCase().includes(packageSize.toLowerCase())
        ? [description, packageSize].filter(Boolean).join(' · ')
        : description;
    return {
      id: item.id,
      menuItemId: item.menuItem.id,
      menuSection: menuSection(item.menuItem),
      name: translation?.name ?? this.localised(item.menuItem.baseNameI18n, language, 'Menu item'),
      description: guestDescription,
      allergenDisclosure: allergensEnabled ? (translation?.allergenDisclosure ?? null) : null,
      priceMinor: String(promotion?.priceMinor ?? item.priceMinor),
      regularPriceMinor: String(item.priceMinor),
      promotion: promotion
        ? {
            id: promotion.id,
            name: localisedPromotionName(promotion.nameI18n, language),
            endsAt: promotion.endsAt?.toISOString() ?? null,
          }
        : null,
      currency: item.currency,
      imageUrl: item.menuItem.imageUrl,
      photos: gallery(item.menuItem).map(({ url, alt }) => ({ url, alt })),
      photoFit: item.menuItem.imageFit,
      allergenTags: allergensEnabled ? item.menuItem.allergenTags : [],
      dietaryTags: item.menuItem.dietaryTags,
      category: item.menuItem.category?.isActive
        ? {
            id: item.menuItem.category.id,
            parentId: item.menuItem.category.parentId,
            code: item.menuItem.category.code,
            name: this.localised(
              item.menuItem.category.nameI18n,
              language,
              item.menuItem.category.code,
            ),
          }
        : null,
      featured: item.featured,
      kitchenStation: item.kitchenStation,
      available: availableStock(item.menuItem, item) !== 0,
      daypart: parseItemDayparts(item.availabilityWindows),
      modifierGroups: item.menuItem.modifierGroups.map((group: any) => ({
        id: group.id,
        name: this.localised(group.nameI18n, language, 'Options'),
        type: group.type,
        min: group.min,
        max: group.max,
        options: group.options.map((option: any) => ({
          id: option.id,
          name: this.localised(option.nameI18n, language, 'Option'),
          priceDeltaMinor: String(option.priceDeltaMinor),
          allergenTags: allergensEnabled ? option.allergenTags : [],
        })),
      })),
      recommendations: [],
    };
  }

  private formatRecommendation(item: any, language: LanguageTag, timeZone: string) {
    const translation = this.translation(item.menuItem.translations, language);
    const promotion = resolvePromotion(
      item.promotions ?? [],
      timeZone,
      new Date(),
      item.priceMinor,
    );
    return {
      id: item.id,
      name: translation?.name ?? this.localised(item.menuItem.baseNameI18n, language, 'Menu item'),
      priceMinor: String(promotion?.priceMinor ?? item.priceMinor),
      regularPriceMinor: String(item.priceMinor),
      currency: item.currency,
      imageUrl: item.menuItem.imageUrl,
    };
  }

  private translation(translations: any[], language: string) {
    const exact = translations.find((entry) => entry.language === language);
    if (exact) return exact;
    const base = language.split('-')[0];
    return translations.find((entry) => entry.language === base) ?? translations[0];
  }

  private languageFallbacks(language: string) {
    const base = language.split('-')[0];
    return [...new Set([language, base, 'en'])];
  }

  private enabledLanguage(requested: LanguageTag, fallback: string): LanguageTag {
    const supported = this.supportedLanguages();
    if (supported.includes(requested)) return requested;
    const validFallback = supported.find((language) => language === fallback);
    return validFallback ?? supported[0] ?? 'en';
  }

  private supportedLanguages(): LanguageTag[] {
    return (this.config.get<LanguageTag[]>('hotel.guestLanguages') ?? [
      'en',
      'pcm',
    ]) as LanguageTag[];
  }

  private localised<T extends string | null>(
    value: unknown,
    language: string,
    fallback: T,
  ): string | T {
    const names = (value ?? {}) as Record<string, string>;
    return (
      names[language] ??
      names[language.split('-')[0] ?? ''] ??
      names.en ??
      names['en-NG'] ??
      Object.values(names)[0] ??
      fallback
    );
  }
}

export function hotelService(data: unknown) {
  const t = (data as { hotelService?: unknown } | null)?.hotelService;
  return t === 'laundry' ||
    t === 'maintenance' ||
    t === 'towels' ||
    t === 'spa' ||
    t === 'concierge'
    ? t
    : undefined;
}
