import type { PrismaClient } from '@prisma/client';
import { BrandIdentitySchema, BrandingConfigSchema } from '@hotelqr/contracts';
import { artworkBrand } from './qr-artwork.js';

export function storedBrand(property: { name: string; branding: unknown }) {
  const raw = (property.branding ?? {}) as Record<string, unknown>;
  const profile = (raw.hotelProfile ?? {}) as Record<string, unknown>;
  const address = profile.address as Record<string, string> | undefined;
  const defaults = {
    displayName: property.name,
    tagline: profile.tagline ?? '',
    websiteUrl: profile.websiteUrl ?? null,
    email: profile.email ?? null,
    phone: profile.telephone ?? '',
    address: address
      ? [
          address.streetAddress,
          address.city,
          address.region,
          address.postalCode,
          address.countryCode,
        ]
          .filter(Boolean)
          .join(', ')
      : '',
  };
  const identity = BrandIdentitySchema.safeParse({
    ...defaults,
    ...((raw.brandKit as object) ?? {}),
  });
  const parsed = BrandingConfigSchema.safeParse({
    ...raw,
    logoUrl: null,
    heroImageUrl: null,
    brandKit: undefined,
  });
  const branding = parsed.success ? parsed.data : BrandingConfigSchema.parse({});
  return {
    identity: identity.success
      ? identity.data
      : BrandIdentitySchema.parse({ displayName: property.name }),
    palette: {
      primaryColor: branding.primaryColor,
      primaryForegroundColor: branding.primaryForegroundColor,
      accentColor: branding.accentColor,
      surfaceColor: branding.surfaceColor,
    },
  };
}

/** Only locally validated raster bytes are embedded; renderers never fetch an asset URL. */
export async function resolveArtworkBrand(
  prisma: PrismaClient,
  property: { id: string; name: string; branding: unknown },
) {
  const assets = await prisma.brandAsset.findMany({
    where: { propertyId: property.id, kind: { in: ['logo', 'logo_dark'] } },
  });
  const { identity } = storedBrand(property);
  const primary = assets.find((asset) => asset.kind === 'logo');
  // A light variation only applies when the admin has also supplied the main logo.
  const light = primary && assets.find((asset) => asset.kind === 'logo_dark');
  return {
    ...artworkBrand(property),
    name: identity.displayName,
    websiteLabel: identity.websiteUrl
      ? new URL(identity.websiteUrl).hostname.replace(/^www\./, '')
      : identity.displayName,
    ...(primary
      ? { logoDataUri: `data:image/png;base64,${Buffer.from(primary.data).toString('base64')}` }
      : {}),
    ...(light
      ? { logoDarkDataUri: `data:image/png;base64,${Buffer.from(light.data).toString('base64')}` }
      : {}),
    headingFont: identity.headingFont,
    bodyFont: identity.bodyFont,
  };
}
