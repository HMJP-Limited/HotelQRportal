import { BrandIdentitySchema, BrandingConfigSchema } from '@hotelqr/contracts';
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
  const candidates = {
    ...defaults,
    ...((raw.brandKit as object) ?? {}),
  };
  // A single malformed legacy field must not hide unrelated contact or font settings.
  const identity = BrandIdentitySchema.parse({ displayName: property.name });
  for (const key of Object.keys(BrandIdentitySchema.shape) as (keyof typeof identity)[]) {
    const field = BrandIdentitySchema.shape[key].safeParse(Reflect.get(candidates, key));
    if (field.success) Object.assign(identity, { [key]: field.data });
  }
  const parsed = BrandingConfigSchema.safeParse({
    ...raw,
    logoUrl: null,
    heroImageUrl: null,
    brandKit: undefined,
  });
  const branding = parsed.success ? parsed.data : BrandingConfigSchema.parse({});
  return {
    identity,
    palette: {
      primaryColor: branding.primaryColor,
      primaryForegroundColor: branding.primaryForegroundColor,
      accentColor: branding.accentColor,
      surfaceColor: branding.surfaceColor,
    },
  };
}

export function invoiceName(property: { name: string; branding: unknown }) {
  const override = (property.branding as { invoiceName?: unknown } | null)?.invoiceName;
  return typeof override === 'string' && override.trim() ? override.trim() : property.name;
}

// Receipt preferences affect presentation only. Keep the public profile and
// the supplier contact snapshot intact when hiding a line on a receipt.
export function receiptContacts(branding: unknown) {
  const values = branding as Record<string, unknown> | null;
  return {
    receiptEmail: values?.receiptEmail !== false,
    receiptPhone: values?.receiptPhone !== false,
    receiptWebsite: values?.receiptWebsite !== false,
  };
}

export function receiptHeader(
  branding: unknown,
  identity: ReturnType<typeof storedBrand>['identity'],
) {
  const flags = receiptContacts(branding);
  return {
    address: identity.address,
    phone: flags.receiptPhone ? identity.phone : undefined,
    email: flags.receiptEmail ? (identity.email ?? undefined) : undefined,
    website: flags.receiptWebsite ? (identity.websiteUrl ?? undefined) : undefined,
  };
}
