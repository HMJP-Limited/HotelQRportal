import { ApiError } from './api.js';
export type Match = {
  id: string;
  number: string;
  kind: string;
  same: boolean;
  items: string;
  placedAt: string;
  currency: string;
  total: number;
  status: string;
};
export const describeMatch = (r: Match) =>
  [
    r.number,
    r.kind,
    r.same ? 'Same destination' : 'Different destination',
    new Date(r.placedAt).toLocaleString(),
    r.status,
    r.currency + ' ' + (r.total / 100).toFixed(2),
    r.items,
  ].join(' · ');
export async function submitChecked<T>(send: (token?: string) => Promise<T>, interactive = true) {
  try {
    return await send();
  } catch (e) {
    if (!(e instanceof ApiError) || !interactive || e.status !== 409 || !e.repeat) throw e;
    const { token, matches, count } = e.repeat;
    if (
      !window.confirm(
        'Possible duplicate · ' +
          count +
          ' related order(s)\n\n' +
          matches.map(describeMatch).join('\n\n') +
          '\n\nChoose OK only if you have verified this is a separate order. Cancel to stop and review the existing order.',
      )
    )
      throw e;
    return send(token);
  }
}
