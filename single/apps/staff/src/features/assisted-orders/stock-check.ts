import { useRef, useEffect } from 'react';
import { api } from '../../lib/api.js';
type Product = { id: string; name: string; stockLimit?: number };
type Draft = { outletMenuItemId: string; quantity: number };
export function stockError(item: Product, lines: Draft[], units: number) {
  const count = lines.reduce(
    (n, line) => (line.outletMenuItemId === item.id ? n + line.quantity : n),
    0,
  );
  return item.stockLimit !== undefined && count + units > item.stockLimit
    ? 'Out of stock · ' +
        item.name +
        (item.stockLimit > 0
          ? ' (available to add: ' + Math.max(0, item.stockLimit - count) + ')'
          : '')
    : '';
}
// Don't let a late response append to a different ticket, outlet or unmounted editor.
export function useStockCheck(outlet: string, lines: Draft[], warn: (text: string) => void) {
  const pending = useRef(false);
  const current = useRef<{ lines: Draft[]; outlet: string } | null>(null);
  useEffect(() => {
    current.current = { lines, outlet };
    return () => {
      current.current = null;
    };
  }, [lines, outlet]);
  return async (item: Product, units: number): Promise<boolean> => {
    if (pending.current) return false;
    if (item.stockLimit === undefined) return true;
    const valid = () => current.current?.lines === lines && current.current?.outlet === outlet;
    const error = stockError(item, lines, units);
    if (error) {
      warn(error);
      return false;
    }
    pending.current = true;
    try {
      const { limit } = await api<{ limit: number | null }>(
        '/api/v1/staff/assisted-orders/outlets/' + outlet + '/stock/' + item.id,
      );
      if (!valid()) return false;
      const problem = stockError({ ...item, stockLimit: limit ?? 0 }, lines, units);
      if (problem) warn(problem);
      return !problem;
    } catch {
      if (valid()) warn('Unable to verify stock. Reconnect and try again.');
      return false;
    } finally {
      pending.current = false;
    }
  };
}
