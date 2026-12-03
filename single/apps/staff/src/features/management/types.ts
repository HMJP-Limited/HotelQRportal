import type { AllergenStandard, AllergenTag, RetentionPolicy } from '@hotelqr/contracts';

export interface Property {
  id: string;
  mobileCode: string | null;
  reservationUrl: string | null;
  name: string;
  baseCurrency: string;
  timeZone: string;
  locale: string;
  branding: {
    logoUrl?: string | null;
    heroImageUrl?: string | null;
    primaryColor?: string;
    primaryForegroundColor?: string;
    accentColor?: string;
    surfaceColor?: string;
  } | null;
  currencyDisplay: {
    rates?: Record<string, string>;
    updatedAt?: string;
  } | null;
  allergenStandard: AllergenStandard;
  allergensEnabled?: boolean;
  allergenTags: AllergenTag[];
  retentionPolicy: RetentionPolicy | null;
}
export interface FinancialArchive {
  id: string;
  calendarYear: number;
  sha256: string;
  sizeBytes: number;
  recordCount: number;
  retainedUntil: string;
}
export interface Outlet {
  id: string;
  propertyId: string;
  nameI18n: Record<string, string>;
  type: string;
  status: string;
  leadTimeMinutes: number;
  isAcceptingOrders?: boolean;
  daypartConfig?: Array<{ daypart: string; start: string; end: string }>;
  minOrderAmount: number | null;
  maxOrderAmount: number | null;
  _count: { outletMenuItems: number; tables: number };
}
export interface MenuItem {
  id: string;
  propertyId: string;
  sku: string;
  sourceData?: unknown;
  baseNameI18n: Record<string, string>;
  baseDescI18n: Record<string, string>;
  isActive: boolean;
  allergenTags: string[];
  dietaryTags: string[];
  categoryId?: string | null;
  category?: { id: string; nameI18n: Record<string, string> } | null;
  costPriceMinor?: number | null;
  brand?: string | null;
  packageSize?: string | null;
  alcoholic?: boolean | null;
  reviewRequired?: boolean;
  reviewNote?: string | null;
  imageUrl?: string | null;
  imageAlt?: string;
  galleryPhotos?: { url: string; alt: string }[];
  imageFit?: 'contain' | 'cover' | null;
  imageSourceUrl?: string | null;
  catalogManaged?: boolean;
  catalogOutletId?: string | null;
  catalogAssignmentMode?: 'legacy' | 'selected';
  catalogOutletIds?: string[];
  basePriceMinor?: number | null;
  kitchenStation?: string;
  stockTracked?: boolean;
  stockUnit?: string;
  revision?: number;
  stockBalances?: StockBalance[];
  outletMenuItems?: ProductOutletBinding[];
  modifierGroups?: Array<{
    id: string;
    nameI18n: Record<string, string>;
    type: 'single' | 'multiple';
    min: number;
    max: number | null;
    options: Array<{
      id: string;
      nameI18n: Record<string, string>;
      priceDeltaMinor: number;
      allergenTags: string[];
      dietaryTags: string[];
      isActive: boolean;
    }>;
  }>;
  translations: Array<{
    language: string;
    version: number;
    status: string;
    name?: string;
    description?: string | null;
    allergenDisclosure?: string | null;
  }>;
}
export interface ProductOutletBinding {
  id: string;
  outletId: string;
  priceMinor: number;
  currency: string;
  isAvailable: boolean;
  priceOverrideMinor: number | null;
  priceSource?: 'legacy' | 'default' | 'custom';
  stockMode: 'shared' | 'outlet';
  revision: number;
  kitchenStation: string;
  availabilityWindows: string[];
  featured: boolean;
  sortOrder: number;
}
export interface MenuCategory {
  id: string;
  nameI18n: Record<string, string>;
  isActive: boolean;
}
export interface OutletMenuItem {
  id: string;
  sortOrder?: number;
  menuItemId: string;
  priceMinor: number;
  currency: string;
  isAvailable: boolean;
  availabilityWindows: string[];
  featured: boolean;
  kitchenStation: 'general' | 'hot' | 'cold' | 'bar' | 'pastry';
  menuItem: MenuItem;
  promotions: Array<{
    id: string;
    nameI18n: Record<string, string>;
    priceMinor: number;
    daysOfWeek: number[];
    dailyStart: string | null;
    dailyEnd: string | null;
    startsAt: string | null;
    endsAt: string | null;
    isActive: boolean;
  }>;
  recommendationsFrom: Array<{
    id: string;
    type: 'upsell' | 'cross_sell';
    target: { id: string; menuItem: MenuItem };
  }>;
}
export interface Room {
  id: string;
  number: string;
  floor?: string;
  wing?: string;
  section?: string;
  directions?: string;
  mapUrl?: string;
}
export interface Table {
  id: string;
  label: string;
  seats?: number;
  section?: string;
  directions?: string;
  mapUrl?: string;
}

export interface StockBalance {
  id: string;
  locationKey: string;
  onHand: number;
  reserved: number;
  revision: number;
  movements?: Array<{
    id: string;
    kind: string;
    quantity: number;
    reservedDelta: number;
    reason: string;
    createdAt: string;
  }>;
  reservations?: Array<{ orderId: string; quantity: number; createdAt: string }>;
}
