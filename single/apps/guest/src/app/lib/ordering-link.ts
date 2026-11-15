export function orderingLink(value: string, origin: string): { url: string } | { error: string } {
  const raw = value.trim();
  if (!raw) return { error: 'Paste the ordering link from your hotel’s QR card.' };
  if (raw.length > 4096) return { error: 'That link is too long. Check the link on your QR card.' };
  try {
    const url = raw.startsWith('v1.')
      ? new URL(`/r/${encodeURIComponent(raw)}`, origin)
      : new URL(raw, origin);
    if (
      url.origin !== origin ||
      url.username ||
      url.password ||
      !/^\/r\/[^/]+\/?$/.test(url.pathname)
    )
      return { error: 'Use an ordering link for this hotel, starting with /r/.' };
    return { url: url.toString() };
  } catch {
    return { error: 'That link could not be read. Check it and try again.' };
  }
}
