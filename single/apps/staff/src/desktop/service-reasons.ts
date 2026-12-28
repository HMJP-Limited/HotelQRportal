type Service = { mode?: string; outcome?: string; extraBreakfast?: number; extraProtein?: number };
export function serviceReasons(rows: Service[]) {
  const has = (v: string) => rows.some((r) => (r.outcome ?? r.mode ?? 'restaurant') === v);
  return [
    ...(has('restaurant')
      ? ['Breakfast service', 'Morning service log', 'Restaurant attendance confirmed']
      : []),
    ...(has('delivery') ? ['Room delivery requested', 'Room delivery completed'] : []),
    ...(rows.some((r) => r.extraBreakfast) ? ['Extra breakfast requested'] : []),
    ...(rows.some((r) => r.extraProtein) ? ['Additional protein requested'] : []),
    ...(has('register') ? ['Guest occupancy confirmed', 'Additional guest registered'] : []),
    ...(has('missed') ? ['Guest did not respond', 'Early departure'] : []),
    ...(has('declined') ? ['Guest declined service'] : []),
    'Missed register entry',
  ];
}
