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
  allergensEnabled?: boolean;
  allergenStandard: AllergenStandard;
  allergenTags: AllergenTag[];
  retentionPolicy: RetentionPolicy | null;
}
export interface FinancialArchive {
  id: string;
  calendarYear: number;
  createdAt?: string;
  objectKey?: string;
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
  minOrderAmount: number | null;
  maxOrderAmount: number | null;
  _count: { outletMenuItems: number; tables: number };
}
export interface MenuItem {
  id: string;
  propertyId: string;
  sku: string;
  baseNameI18n: Record<string, string>;
  baseDescI18n: Record<string, string>;
  isActive: boolean;
  allergenTags: string[];
  dietaryTags: string[];
  categoryId?: string | null;
  category?: { id: string; nameI18n: Record<string, string> } | null;
  translations: Array<{ language: string; version: number; status: string }>;
}
export interface MenuCategory {
  id: string;
  nameI18n: Record<string, string>;
  isActive: boolean;
}
export interface OutletMenuItem {
  id: string;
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
