// Store the physical value separately. Equivalent GTIN representations share one key.
export function retailCode(input: string) {
  const text = input.trim();
  const digital = /^https:\/\/id\.gs1\.org\/01\/(\d{14})(?:[/?#].*)?$/i.exec(text);
  const ai = /^(?:(?:\]d2|\]C1)01|\(01\))([0-9]{14})(?:.*)?$/i.exec(text);
  const code = digital?.[1] ?? ai?.[1] ?? text;
  if (!/^[\w.\-/]{3,64}$/.test(code) || /^0+$/.test(code)) return null;
  if (!/^\d+$/.test(code)) return code.toUpperCase();
  if (![8, 12, 13, 14].includes(code.length)) return null;
  const full = code.padStart(14, '0');
  return full.split('').reduce((sum, d, i) => sum + Number(d) * (i % 2 ? 1 : 3), 0) % 10 === 0
    ? full
    : null;
}
export function expandUpce(code: string) {
  if (!/^[01]\d{7}$/.test(code)) return '';
  const [n, a, b, c, d, e, f, k] = code.split('') as [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  return [
    n,
    a,
    b,
    Number(f) < 3
      ? f + '0000' + c + d + e
      : f === '3'
        ? c + '00000' + d + e
        : f === '4'
          ? c + d + '00000' + e
          : c + d + e + '0000' + f,
    k,
  ].join('');
}
export type ScanLink = {
  id?: string;
  key: string;
  units: number;
  label: string;
  alternative?: string;
};
export function resolveScan<T extends { id: string; sku?: string | null; barcodes?: ScanLink[] }>(
  items: T[],
  scan: string,
) {
  const raw = scan.trim().toUpperCase();
  if (!raw) return;
  const key = retailCode(scan);
  const hits = items.flatMap((item) => {
    const link = item.barcodes?.find((x) => x.key === key);
    if (!link && item.sku?.trim().toUpperCase() !== raw) return [];
    return [
      {
        item,
        scanLinkId: link?.id,
        units: link?.units ?? 1,
        alternative: link?.alternative ? items.find((x) => x.id === link.alternative) : undefined,
        label: link?.label,
      },
    ];
  });
  return hits.length === 1 ? hits[0] : undefined;
}
