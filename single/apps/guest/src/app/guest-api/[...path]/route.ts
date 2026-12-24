import type { NextRequest } from 'next/server';
import { allowedGuestPath } from '../../lib/guest-proxy-policy';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ path: string[] }> };

export async function GET(request: NextRequest, context: RouteContext) {
  return proxy(request, (await context.params).path);
}

export async function POST(request: NextRequest, context: RouteContext) {
  return proxy(request, (await context.params).path);
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  return proxy(request, (await context.params).path);
}

export async function PUT(request: NextRequest, context: RouteContext) {
  return proxy(request, (await context.params).path);
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  return proxy(request, (await context.params).path);
}

async function proxy(request: NextRequest, pathParts: string[]) {
  const path = pathParts.map(encodeURIComponent).join('/');
  if (!allowedGuestPath(path, request.method)) {
    return Response.json(
      { error: { code: 'NOT_FOUND', message: 'Route not found' } },
      { status: 404 },
    );
  }
  const sessionToken = request.cookies.get('sid')?.value;
  if (!sessionToken) {
    return Response.json(
      { error: { code: 'NO_SESSION', message: 'Guest session required' } },
      { status: 401 },
    );
  }

  const apiOrigin = (process.env.API_URL ?? 'http://hotelqrportal:3001').replace(/\/$/, '');
  const target = new URL(`${apiOrigin}/api/v1/${path}`);
  target.search = request.nextUrl.search;
  const body = ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer();
  const response = await fetch(target, {
    method: request.method,
    headers: {
      'x-guest-session': sessionToken,
      ...(request.headers.get('content-type')
        ? { 'content-type': request.headers.get('content-type')! }
        : {}),
      ...(request.headers.get('idempotency-key')
        ? { 'idempotency-key': request.headers.get('idempotency-key')! }
        : {}),
    },
    ...(body && body.byteLength > 0 ? { body } : {}),
    cache: 'no-store',
    redirect: 'manual',
  });
  const headers = new Headers({ 'cache-control': 'no-store' });
  const contentType = response.headers.get('content-type');
  if (contentType) headers.set('content-type', contentType);
  const contentDisposition = response.headers.get('content-disposition');
  if (contentDisposition) headers.set('content-disposition', contentDisposition);
  return new Response(response.body, { status: response.status, headers });
}
