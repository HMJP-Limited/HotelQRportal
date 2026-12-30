import { ForbiddenException } from '@nestjs/common';

type Assignment = { role: string };

// A director may hold several outlet assignments but cannot inherit operational
// privileges from another assignment, an old task grant, or a reporting override.
export function checkDirectorRequest(assignments: Assignment[], method: string, route: string) {
  if (!assignments.some((r) => r.role === 'director')) return;
  const ownAccount =
    route.startsWith('/api/v1/auth/') ||
    (route === '/api/v1/staff/workspace-theme' && method === 'GET');
  const connector =
    (method === 'POST' &&
      ['/api/v1/staff/mcp/connection', '/api/v1/staff/mcp/consent'].includes(route)) ||
    (['GET', 'POST'].includes(method) && route === '/api/v1/staff/mcp/actions/:id');
  const greetings =
    (method === 'GET' &&
      [
        '/api/v1/greetings/:property',
        '/api/v1/greetings/:property/card',
        '/api/v1/greetings/:property/export',
      ].includes(route)) ||
    (method === 'POST' && route === '/api/v1/greetings/:property/campaigns/:id/:action');
  const read =
    (['GET', 'POST'].includes(method) &&
      route === '/api/v1/staff/transactions/paid-reversals/:propertyId') ||
    (method === 'POST' && route === '/api/v1/staff/transactions/paid-void') ||
    (method === 'POST' &&
      route === '/api/v1/staff/hotel-controls/:propertyId/guides/:guide/acknowledge') ||
    (method === 'GET' && route === '/api/v1/staff/hotel-controls/:propertyId/people') ||
    (method === 'GET' &&
      ([
        '/api/v1/staff/hotel-controls/:propertyId/daily',
        '/api/v1/staff/hotel-controls/:propertyId/guides',
        '/api/v1/staff/hotel-controls/:propertyId/guides/:guide',
        '/api/v1/staff/hotel-controls/:propertyId/daily/access',
      ].includes(route) ||
        route.startsWith('/api/v1/staff/oversight/') ||
        [
          '/api/v1/staff/shift-balances/:propertyId',
          '/api/v1/staff/shift-balances/:propertyId/rights',
        ].includes(route) ||
        /^\/api\/v1\/staff\/breakfast\/:propertyId(?:\/(?:access|report|exceptions))?$/.test(
          route,
        ) ||
        route === '/api/v1/staff/owner-orders/:propertyId' ||
        [
          '/api/v1/staff/mobile/printing/:outletId/rules',
          '/api/v1/staff/my-access',
          '/api/v1/staff/appearance/policy/:id',
          '/api/v1/staff/appearance',
          '/api/v1/staff/auth-appearance',
        ].includes(route)));
  const optional =
    method === 'POST' &&
    [
      '/api/v1/staff/mobile/terminal',
      '/api/v1/staff/shift-balances/:propertyId/verify',
      '/api/v1/staff/owner-orders/:propertyId',
      '/api/v1/staff/oversight/:propertyId/staff-shifts/corrections/review',
      '/api/v1/staff/oversight/:propertyId/director/review',
      '/api/v1/staff/oversight/:propertyId/director/analysis',
    ].includes(route);
  if (
    ownAccount ||
    ((greetings || read || optional || connector) &&
      assignments.every((r) => r.role === 'director'))
  )
    return;
  throw new ForbiddenException('This action is outside the Director workspace.');
}

export function checkDirectorCombination(role: string, existing: Assignment[]) {
  if (existing.some((r) => (r.role === 'director') !== (role === 'director')))
    throw new ForbiddenException(
      'Director is a reporting-only role. Edit the existing role or remove other assignments first.',
    );
}
