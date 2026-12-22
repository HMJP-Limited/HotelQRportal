// The inside bar is listed as "Pool Bar Inside" in the hotel catalogue.
const pickupBars = new Set(['outside pool bar', 'inner bar', 'inside pool bar', 'pool bar inside']);

export function defaultDestination(name?: string) {
  return name && pickupBars.has(name.trim().toLowerCase().replace(/\s+/g, ' ')) ? 'pickup' : '';
}
