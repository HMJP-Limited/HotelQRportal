// A Director or Super Admin must enrol a local authenticator even when a first factor
// (such as a passkey or company SSO) already carries MFA assurance.
export const MFA_ROLES = new Set([
  'ceo',
  'hotel_manager',
  'supervisor',
  'manager',
  'property_admin',
  'group_admin',
  'director',
]);

export function requiresAuthenticator(assignments: readonly { role: string }[]) {
  return assignments.some(({ role }) => role === 'director' || role === 'group_admin');
}
