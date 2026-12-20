export type TicketJob = {
  job: string;
  requestId: string;
  original: boolean;
  ordinal: number;
  team: string;
  station: string;
  created: string;
  state: string;
  canReview: boolean;
};
export type ServiceSale = {
  id: string;
  number: string;
  currency: string;
  teams: string;
  services: string;
  total: number;
  captured: string;
  refunds: string;
  cash: string;
  payouts: string;
  postings: string | null;
};
export function balance(row: ServiceSale) {
  const net = Number(row.captured) + Number(row.cash) - Number(row.refunds) - Number(row.payouts);
  return { net, difference: row.total - net };
}
export function canCheck(row: TicketJob) {
  return row.canReview && !['confirmed', 'missing'].includes(row.state);
}
export function jobLabel(row: TicketJob) {
  return (
    (
      {
        issued: 'Awaiting printer result',
        submitted: 'Sent · Check paper',
        confirmed: 'Paper confirmed',
        missing: 'No output',
        failed: 'Failed · Check paper',
        unconfirmed: 'Check paper',
        cancelled: 'Cancelled',
      } as Record<string, string>
    )[row.state] ?? 'Check paper'
  );
}
export function serviceCopies(system: boolean, requested: number) {
  if (!Number.isInteger(requested) || requested < 1 || requested > 3)
    throw Error('Check copy settings');
  return system ? 1 : requested;
}
export function serviceReceipt(job: { id: string; route: string; ref: string; tracked?: boolean }) {
  return job.tracked && job.route.startsWith('dept-') ? { request: job.ref } : {};
}
