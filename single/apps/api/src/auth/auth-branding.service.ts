import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import {
  AuthLogoWidthSchema,
  BrandingConfigSchema,
  BrandFontSchema,
  resolveGuestPresentation,
  PublicGuestAppearanceSchema,
  type PublicAuthBranding,
} from '@hotelqr/contracts';

@Injectable()
export class AuthBrandingService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
  ) {}

  async read(): Promise<PublicAuthBranding> {
    return this.brand(await this.publicProperty());
  }

  private brand(
    property: Awaited<ReturnType<AuthBrandingService['publicProperty']>>,
  ): PublicAuthBranding {
    const fallback: PublicAuthBranding = {
      hotelName: this.config.get<string>('hotel.brandName')?.trim() || 'HotelQR',
      revision: 0,
      authLogoWidth: AuthLogoWidthSchema.parse(undefined),
      logoUrl: null,
      logoDarkUrl: null,
      iconUrl: null,
      faviconUrl: null,
    };
    if (!property) return fallback;
    const raw = property.branding as {
      brandKit?: { displayName?: unknown; authLogoWidth?: unknown };
    } | null;
    const url = (kind: string) => {
      const asset = property.brandAssets.find((item) => item.kind === kind);
      return asset
        ? `/api/v1/brand-assets/${property.id}/${kind}/${asset.sha256}.${asset.contentType === 'image/webp' ? 'webp' : 'png'}`
        : null;
    };
    return {
      hotelName:
        typeof raw?.brandKit?.displayName === 'string' && raw.brandKit.displayName.trim()
          ? raw.brandKit.displayName.trim()
          : property.name,
      revision: property.brandRevision,
      authLogoWidth: AuthLogoWidthSchema.catch(156).parse(raw?.brandKit?.authLogoWidth),
      logoUrl: url('logo'),
      logoDarkUrl: url('logo_dark'),
      iconUrl: url('icon'),
      faviconUrl: url('favicon'),
    };
  }
  private async publicProperty() {
    const propertyId =
      this.config.get<string>('staff.authPropertyId') ||
      this.config.get<string>('sso.defaultPropertyId');
    if (!propertyId && this.config.get<string>('deploymentMode') !== 'single') return null;
    return this.prisma.property.findFirst({
      where: propertyId
        ? { id: propertyId, status: 'active' }
        : {
            status: 'active',
            roleAssignments: {
              some: { role: 'group_admin', outletId: null, user: { status: 'active' } },
            },
          },
      select: {
        id: true,
        name: true,
        branding: true,
        locale: true,
        brandRevision: true,
        brandAssets: { select: { kind: true, sha256: true, contentType: true } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async guestAppearance() {
    const property = await this.publicProperty();
    const branding = BrandingConfigSchema.safeParse(property?.branding ?? {});
    const safe = branding.success ? branding.data : BrandingConfigSchema.parse({});
    const presentation = resolveGuestPresentation(safe.guestExperience);
    const kit = safe.brandKit;
    const brand = this.brand(property);
    return PublicGuestAppearanceSchema.parse({
      brand,
      design: presentation.design,
      colourMode: presentation.colourMode,
      density: presentation.density,
      locale: property?.locale ?? 'en',
      tagline: kit?.tagline ?? '',
      headingFont: BrandFontSchema.catch('inter').parse(kit?.headingFont),
      bodyFont: BrandFontSchema.catch('inter').parse(kit?.bodyFont),
      palette: {
        primaryColor: safe.primaryColor,
        primaryForegroundColor: safe.primaryForegroundColor,
        accentColor: safe.accentColor,
        surfaceColor: safe.surfaceColor,
      },
    });
  }
}
