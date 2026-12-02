type Portal = 'owner' | 'staff';
const key = (portal: Portal) => `hotelqr.${portal}.report-return`;

/** Restrict authentication return targets to canonical, same-portal report links. */
export function canonicalReportLink(portal: Portal, target: string): string | null {
  const path = portal === 'owner' ? '/reports/library' : '/reports';
  if (!target.startsWith('/') || target.startsWith('//')) return null;
  try {
    const url = new URL(target, 'https://report.invalid');
    const id = url.searchParams.get('report');
    if (
      url.origin !== 'https://report.invalid' ||
      url.pathname !== path ||
      !id ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)
    )
      return null;
    return `${path}?report=${id}`;
  } catch {
    return null;
  }
}

export function rememberReportLink(portal: Portal) {
  if (typeof window === 'undefined') return;
  const target = canonicalReportLink(portal, window.location.pathname + window.location.search);
  if (!target) return;
  try {
    window.sessionStorage.setItem(key(portal), target);
  } catch {
    /* Storage is optional. */
  }
}

export function consumeReportLink(portal: Portal): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const target = window.sessionStorage.getItem(key(portal));
    window.sessionStorage.removeItem(key(portal));
    return target ? canonicalReportLink(portal, target) : null;
  } catch {
    return null;
  }
}

export function clearReportLink(portal: Portal) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(key(portal));
  } catch {
    /* Storage is optional. */
  }
}
