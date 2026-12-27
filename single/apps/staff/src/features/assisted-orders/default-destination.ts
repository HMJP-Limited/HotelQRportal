// The inside bar is listed as "Pool Bar Inside" in the hotel catalogue.
const pickupOutlets = new Set([
  'restaurant',
  'outside pool bar',
  'inner bar',
  'inside pool bar',
  'pool bar inside',
]);

export function defaultDestination(name?: string) {
  return name && pickupOutlets.has(name.trim().toLowerCase().replace(/\s+/g, ' ')) ? 'pickup' : '';
}
