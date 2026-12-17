import type { RunnerTicket } from './types.js';
export type Step = 'claim' | 'out' | 'delivered';
export type DeliveryDraft = {
  id: string;
  step: Step;
  revision: number;
  status: string;
  at: number;
};
type Snapshot = Pick<RunnerTicket, 'id' | 'status' | 'claimedByStaff' | 'revision'>;
export function nextStep(t: Snapshot, user: string): Step | undefined {
  if (!user || !Number.isSafeInteger(t.revision)) return;
  if (!t.claimedByStaff && t.status === 'ready') return 'claim';
  if (t.claimedByStaff !== user) return;
  if (t.status === 'ready' || t.status === 'partial_void') return 'out';
  if (t.status === 'out_for_delivery') return 'delivered';
}
export function canSend(d: DeliveryDraft, rows: Snapshot[], user: string, now = Date.now()) {
  const row = rows.find((t) => t.id === d.id);
  return (
    !!row &&
    !!d.step &&
    d.at <= now &&
    now - d.at <= 1800000 &&
    row.status === d.status &&
    row.revision === d.revision &&
    nextStep(row, user) === d.step
  );
}
