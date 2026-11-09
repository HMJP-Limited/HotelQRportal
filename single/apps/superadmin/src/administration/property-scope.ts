const key = (identityId: string) => `hotelqr.owner.property.${identityId}`;

/** A navigation hint only. The caller must resolve it against owned properties. */
export function readOwnerPropertyHint(identityId: string, fallback: string) {
  const hint = new URLSearchParams(window.location.search).get('propertyId');
  if (hint && hint.length <= 100) return hint;
  try {
    return sessionStorage.getItem(key(identityId)) || fallback;
  } catch {
    return fallback;
  }
}

export function rememberOwnerProperty(identityId: string, propertyId: string) {
  try {
    sessionStorage.setItem(key(identityId), propertyId);
  } catch {
    /* Storage can be unavailable. */
  }
  const url = new URL(window.location.href);
  if (url.searchParams.has('propertyId')) {
    url.searchParams.delete('propertyId');
    window.history.replaceState(
      window.history.state,
      '',
      `${url.pathname}${url.search}${url.hash}`,
    );
  }
}
