export function portalOrigin(input: string) {
  const url = new URL(input);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new Error('Invalid staff origin');
  return url.origin;
}
export function trusted(url: string, origin: string) {
  try {
    const target = new URL(url);
    return (
      target.protocol === 'https:' &&
      target.origin === origin &&
      !target.username &&
      !target.password
    );
  } catch {
    return false;
  }
}
export function signedCard(text: string) {
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:') return;
    return /^\/r\/(v1\.[\w-]{20,64}\.[\w-]{43})\/?$/.exec(url.pathname)?.[1];
  } catch {
    return;
  }
}

export type Command = {
  type: 'hello' | 'scan' | 'alerts' | 'lock' | 'toggleLock' | 'print' | 'printers' | 'kiosk';
  pdf?: string;
};
export function command(data: string): Command | null {
  if (data.length > 8_000_000) return null;
  try {
    const value = JSON.parse(data);
    if (
      !['hello', 'scan', 'alerts', 'lock', 'toggleLock', 'print', 'printers', 'kiosk'].includes(
        value?.type,
      )
    )
      return null;
    if (
      value.type === 'print' &&
      (typeof value.pdf !== 'string' ||
        !/^data:application\/pdf;base64,JVBERi0[A-Za-z0-9+/=]+$/.test(value.pdf))
    )
      return null;
    return value;
  } catch {
    return null;
  }
}
