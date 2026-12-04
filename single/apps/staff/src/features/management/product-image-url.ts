export function safeHttpUrl(value?: string | null) {
  try {
    const url = new URL(value ?? '');
    return ['https:', 'http:'].includes(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}
export function productImageUrl(value?: string | null) {
  if (value?.startsWith('/api/v1/catalog/images/')) return value;
  if (/^data:image\/(png|jpeg|webp);base64,/i.test(value ?? '')) return value!;
  const url = safeHttpUrl(value);
  return url
    ? new URL(url).pathname.startsWith('/api/v1/catalog/images/')
      ? new URL(url).pathname
      : url
    : undefined;
}
