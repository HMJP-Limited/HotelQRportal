export type CloseItem = {
  id: string;
  at: string;
  outlet: string;
  reference: string;
  status: string;
  value: number;
  due: number;
  info: string;
  category: string;
  version: string;
  action?: 'Service' | 'NoTrade' | 'StockReview';
  staff?: string;
  person?: string;
  vat?: number;
  original?: number;
  originalVat?: number;
  ledger?: number;
  ledgerVat?: number;
  providerRef?: string;
  links?: { id: string; label: string; units: number }[];
  exceptions?: string[];
  payment?: string;
  source?: string;
  pending?: boolean;
  ageMinutes?: number;
  serviceHold?: string;
  overdue?: boolean;
};
export type CloseCase = {
  id: string;
  state: string;
  owner: string;
  due: string;
  note: string;
  who: string;
  updated: string;
  revision: number;
  version: string;
  author: string;
  history: string[];
  recount?: number;
  movement?: string;
};
export type CloseReview = {
  ledger?: {
    income: string;
    expense: string;
    result: string;
    cost: string;
    balanced: boolean;
    missing: number;
    unclassified: number;
  };
  hotel: { name: string; zone: string; currency: string; today: string };
  from: string;
  through: string;
  items: CloseItem[];
  cases: CloseCase[];
  people: { id: string; name: string }[];
  rights: { manage: boolean; accounts: boolean; owner: boolean; export: boolean };
  cutoff: number;
  quick: boolean;
  serviceMinutes?: number;
  priorService?: boolean;
  policyRevision: number;
};
export function serviceQueue(status: string, due: number, placed: string, today: string) {
  if (['cancelled', 'voided', 'expired'].includes(status)) return 'Cancelled and voided';
  if (['completed', 'delivered', 'completed_with_comp'].includes(status))
    return due > 0 ? 'Delivered with balance' : 'Completed';
  return due > 0 ? 'Unpaid, service pending' : 'Covered, service pending';
}
export function caseState(item: CloseItem, c: CloseCase | undefined, today: string) {
  if (!c) return 'Unassigned';
  if (
    c.state === 'Approved' &&
    ((item.status === 'completed' && item.due === 0) || item.status === 'No trading')
  )
    return 'Approved';
  if (c.version !== item.version) return 'Reopened';
  if (c.state === 'Resolved' || c.state === 'Approved') return c.state;
  return c.due < today ? 'Overdue' : c.state;
}
export function suggestCredit<T extends { due: number; reference: string; info: string }>(
  rows: T[],
  ref: string,
  minor: number,
) {
  const token = ref.trim().toLowerCase();
  if (!token || !Number.isSafeInteger(minor) || minor <= 0) return undefined;
  const matching = rows.filter((r) =>
    [r.reference, ...r.info.split(' · ')].some((x) => x.toLowerCase() === token),
  );
  return matching.length === 1 && matching[0]?.due === minor ? matching[0] : undefined;
}
