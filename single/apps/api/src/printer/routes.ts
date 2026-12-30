import { z } from 'zod';
const target = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9._-]{1,64}$/)
  .nullable();
export const Routes = z
  .object({
    enabled: z.boolean(),
    desktopKitchen: z.boolean().optional(),
    kitchen: target,
    bar: target,
    cashier: target,
    terminal: target,
    drawer: z.boolean(),
    stations: z
      .array(z.object({ station: target.unwrap(), printer: target.unwrap() }).strict())
      .max(40),
  })
  .strict()
  .refine((r) => !r.drawer || !!r.cashier, 'Select the cashier printer before enabling the drawer')
  .refine(
    (r) => new Set(r.stations.map((s) => s.station)).size === r.stations.length,
    'Choose one printer per station',
  );
export type Routing = z.infer<typeof Routes>;
export const defaults: Routing = {
  enabled: true,
  kitchen: null,
  bar: null,
  cashier: null,
  terminal: null,
  drawer: false,
  stations: [],
};
export function readRoutes(value: unknown) {
  return value == null ? defaults : Routes.parse(value);
}
export function serviceStation(snapshot: unknown) {
  const kind = (snapshot as { serviceType?: string } | null)?.serviceType;
  if (kind === 'laundry' || kind === 'maintenance') return kind;
  return kind === 'towels'
    ? 'housekeeping'
    : kind === 'spa'
      ? 'spa'
      : kind === 'concierge'
        ? 'reception'
        : undefined;
}
export function splitTickets<
  T extends { menuItemSnapshot?: unknown; outletMenuItem: { kitchenStation: string } },
>(items: T[], routes: Routing) {
  const groups = new Map<string, T[]>();
  if (routes.enabled)
    for (const item of items) {
      const department = serviceStation(item.menuItemSnapshot);
      const station = department ?? item.outletMenuItem.kitchenStation;
      if (department && !routes.stations.some((s) => s.station === department)) continue;
      const target =
        routes.stations.find((s) => s.station === station)?.printer ??
        (station === 'bar' ? routes.bar : null) ??
        routes.kitchen ??
        '';
      const key = (department ?? (station === 'bar' ? 'bot' : 'kot')) + ':' + target;
      const row = groups.get(key) ?? [];
      row.push(item);
      groups.set(key, row);
    }
  return Array.from(groups, ([key, lines]) => ({
    printer: key.slice(key.indexOf(':') + 1),
    lines,
  }));
}
