const pendingBadge = 'hotelqr.staff.badge-link';
export const badgeSection = 'security-cards';

export function rememberBadgeLink() {
  try {
    sessionStorage.setItem(pendingBadge, '1');
  } catch {
    // Staff can still open Account security when storage is unavailable.
  }
}

export function consumeBadgeLink() {
  try {
    const pending = sessionStorage.getItem(pendingBadge) === '1';
    sessionStorage.removeItem(pendingBadge);
    return pending;
  } catch {
    return false;
  }
}
