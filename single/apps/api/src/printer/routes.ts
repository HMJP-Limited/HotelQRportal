import { z } from 'zod';
const target = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9._-]{1,64}$/)
  .nullable();
export const Routes = z
  .object({
    enabled: z.boolean(),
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
export function splitTickets<T extends { outletMenuItem: { kitchenStation: string } }>(
  items: T[],
  routes: Routing,
) {
  const groups = new Map<string, T[]>();
  if (routes.enabled)
    for (const item of items) {
      const station = item.outletMenuItem.kitchenStation;
      const target =
        routes.stations.find((s) => s.station === station)?.printer ??
        (station === 'bar' ? routes.bar : null) ??
        routes.kitchen ??
        '';
      const key = (station === 'bar' ? 'bot' : 'kot') + ':' + target;
      const row = groups.get(key) ?? [];
      row.push(item);
      groups.set(key, row);
    }
  return Array.from(groups, ([key, lines]) => ({ printer: key.slice(4), lines }));
}
