import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/**
 * Extracts the current guest session from request (set by GuestSessionGuard).
 * Usage: @GuestSession() session: GuestSessionData
 */
export const GuestSession = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest();
  return request.guestSession;
});

/**
 * Extracts the current staff user from request (set by JwtAuthGuard).
 * Usage: @CurrentUser() user: StaffUserData
 */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest();
  return request.user;
});

export const MobileLoyaltySession = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().mobileLoyaltySession,
);

export interface GuestSessionData {
  id: string;
  propertyId: string;
  outletId: string;
  roomId: string | null;
  tableId: string | null;
  deviceLanguage: string;
  displayCurrency: string | null;
}

export interface StaffUserData {
  supervisor?: boolean;
  grants?: import('@hotelqr/contracts').StaffGrant[];
  lockedStation?: 'hot' | 'cold' | 'general' | 'bar' | 'pastry';
  id: string;
  email: string;
  name: string;
  propertyId: string | null;
  roles: { role: string; propertyId: string; outletId?: string }[];
  mfaAt?: number;
  familyId?: string;
  /** Set only on a verified, property-bound native MCP dispatch. */
  mcpGrantId?: string;
}
