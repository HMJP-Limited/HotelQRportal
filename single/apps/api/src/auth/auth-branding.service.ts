import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { AuthLogoWidthSchema, type PublicAuthBranding } from '@hotelqr/contracts';

@Injectable()
export class AuthBrandingService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
  ) {}

  async read(): Promise<PublicAuthBranding> {
    const fallback: PublicAuthBranding = {
      hotelName: this.config.get<string>('hotel.brandName')?.trim() || 'HotelQR',
      revision: 0,
      authLogoWidth: AuthLogoWidthSchema.parse(undefined),
      logoUrl: null,
      logoDarkUrl: null,
      iconUrl: null,
      faviconUrl: null,
    };
    const propertyId =
      this.config.get<string>('staff.authPropertyId') ||
      this.config.get<string>('sso.defaultPropertyId');
    if (!propertyId && this.config.get<string>('deploymentMode') !== 'single') return fallback;
    const property = await this.prisma.property.findFirst({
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
        brandRevision: true,
        brandAssets: { select: { kind: true, sha256: true, contentType: true } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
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
}
