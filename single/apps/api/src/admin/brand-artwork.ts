import type { PrismaClient } from '@prisma/client';
import { storedBrand } from '../common/hotel-identity.js';
export { storedBrand };
import { artworkBrand } from './qr-artwork.js';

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
