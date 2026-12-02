import { cache } from 'react';
import { PublicAuthBrandingSchema, PublicGuestAppearanceSchema } from '@hotelqr/contracts';

/** Only the property's default appearance is public; outlet-specific settings stay session scoped. */
export const guestPublicAppearance = cache(async () => {
  try {
    const origin = (process.env.API_URL ?? 'http://hotelqrportal-api:3001').replace(/\/$/, '');
    const response = await fetch(`${origin}/api/v1/auth/guest-appearance`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    });
    return response.ok ? PublicGuestAppearanceSchema.parse(await response.json()) : null;
  } catch {
    return null;
  }
});

/** Public, single-hotel identity; guest session and staff data are never requested here. */
export const guestPublicBranding = cache(async () => {
  const appearance = await guestPublicAppearance();
  if (appearance) return appearance.brand;
  try {
    const origin = (process.env.API_URL ?? 'http://hotelqrportal-api:3001').replace(/\/$/, '');
    const response = await fetch(`${origin}/api/v1/auth/branding`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return null;
    return PublicAuthBrandingSchema.parse(await response.json());
  } catch {
    return null;
  }
});

/** Never substitute the deployment's default identity for another property's session. */
export async function guestPublicBrandFor(
  context: import('@hotelqr/contracts').GuestPropertyContext | null,
) {
  const brand = await guestPublicBranding();
  if (!brand || !context) return brand;
  return [brand.logoUrl, brand.logoDarkUrl, brand.iconUrl].some((value) => {
    if (!value) return false;
    try {
      return new URL(value, 'https://brand.invalid').pathname.startsWith(
        `/api/v1/brand-assets/${context.propertyId}/`,
      );
    } catch {
      return false;
    }
  })
    ? brand
    : null;
}
export async function guestLogoBrand(context: import('@hotelqr/contracts').GuestPropertyContext) {
  const brand = await guestPublicBrandFor(context);
  return {
    hotelName: brand?.hotelName ?? context.branding.brandKit?.displayName ?? context.propertyName,
    logoUrl: brand?.logoUrl ?? context.branding.logoUrl,
    logoDarkUrl: brand?.logoDarkUrl ?? context.branding.logoDarkUrl,
    iconUrl: brand?.iconUrl ?? context.branding.iconUrl,
    authLogoWidth: brand?.authLogoWidth ?? context.branding.brandKit?.authLogoWidth,
  };
}
