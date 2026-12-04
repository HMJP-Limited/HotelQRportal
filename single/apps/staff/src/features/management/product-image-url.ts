export function safeHttpUrl(value?: string | null) {
  try {
    const url = new URL(value ?? '');
    return ['https:', 'http:'].includes(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}
export function productImageUrl(value?: string | null) {
  const managed = (path: string) =>
    path.startsWith('/api/v1/catalog/images/') || path.startsWith('/api/v1/brand-assets/');
  if (value && managed(value)) return value;
  if (/^data:image\/(png|jpeg|webp);base64,/i.test(value ?? '')) return value!;
  const url = safeHttpUrl(value);
  return url ? (managed(new URL(url).pathname) ? new URL(url).pathname : url) : undefined;
}
