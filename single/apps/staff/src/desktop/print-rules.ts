import { OutletRulesSchema, printRule, type OutletRule } from '@hotelqr/contracts';
import { api } from '../lib/api.js';
export type PrintSource = {
  kind: string;
  a4?: boolean;
  embedded?: number;
  repeat?: boolean;
  manual?: boolean;
  rules?: OutletRule[];
};
export async function loadRules(outlet: string) {
  return OutletRulesSchema.parse(
    await api('/api/v1/staff/mobile/printing/' + encodeURIComponent(outlet) + '/rules'),
  );
}
export async function route(
  outlet: string,
  eventId: string | undefined,
  source: PrintSource,
  devices?: string[],
) {
  const rows = source.rules ? OutletRulesSchema.parse(source.rules) : await loadRules(outlet);
  let original = printRule(rows, source.kind, eventId && !source.manual ? 'automatic' : 'manual');
  if (source.kind === 'kot' && eventId && !source.manual && original?.copies !== 0) {
    const backup = localStorage.getItem('kds-backup:' + outlet);
    if (backup) {
      const { pos, receiptPrinter } = await import('./bridge.js');
      const installed = devices ?? (await pos?.printers());
      if (installed?.includes(backup) && !installed.includes(original?.printer || receiptPrinter()))
        original = {
          kind: 'kot',
          event: 'automatic',
          gateway: null,
          copies: source.embedded || 1,
          ...original,
          printer: backup,
        };
    }
  }
  const repeat = printRule(rows, source.kind, 'reprint');
  return {
    ...(source.a4 && source.kind === 'summary' && !eventId && { a4: true }),
    original: source.repeat ? repeat : original,
    repeat,
    embedded: source.embedded || 1,
  };
}
