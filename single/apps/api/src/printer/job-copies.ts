// Copies are collated into one document before transport, never sent as separate originals.
export function jobCopies(
  kind: string,
  reserved: boolean,
  printing: boolean,
  marked: boolean,
  configured: number,
) {
  if (!printing) return 1;
  if (kind === 'check' && reserved) return marked ? 1 : 2;
  return configured;
}
