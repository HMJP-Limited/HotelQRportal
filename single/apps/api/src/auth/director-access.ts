import { ForbiddenException } from '@nestjs/common';

type Assignment = { role: string };

// A director may hold several outlet assignments but cannot inherit operational
// privileges from another assignment, an old task grant, or a reporting override.
export function checkDirectorRequest(assignments: Assignment[], method: string, route: string) {
  if (!assignments.some((r) => r.role === 'director')) return;
  const ownAccount = route.startsWith('/api/v1/auth/');
  const read =
    method === 'GET' &&
    (route.startsWith('/api/v1/staff/oversight/') ||
      ['/api/v1/staff/appearance', '/api/v1/staff/auth-appearance'].includes(route));
  if (ownAccount || (read && assignments.every((r) => r.role === 'director'))) return;
  throw new ForbiddenException('Directors can only view and export assigned reports.');
}

export function checkDirectorCombination(role: string, existing: Assignment[]) {
  if (existing.some((r) => (r.role === 'director') !== (role === 'director')))
    throw new ForbiddenException(
      'Director is a reporting-only role. Edit the existing role or remove other assignments first.',
    );
}
