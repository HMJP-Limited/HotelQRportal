import type { PricingPolicy } from '@hotelqr/contracts';

type Pricing = { pricing?: PricingPolicy; roomPricing?: PricingPolicy };

// The API resolves the room policy (including any outlet fallback). A cached
// menu from before RC34 may lack it. Never quote a room at the counter rate.
export function destinationPricing(menu: Pricing | undefined, destination: string) {
  return destination.startsWith('room/') ? menu?.roomPricing : menu?.pricing;
}
