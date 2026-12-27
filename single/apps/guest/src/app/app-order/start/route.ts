import { SessionResponseSchema } from '@hotelqr/contracts';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  const host =
    request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ??
    request.headers.get('host') ??
    request.nextUrl.host;
  const protocol =
    request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ??
    request.nextUrl.protocol.replace(':', '');
  const origin = protocol + '://' + host;
  const destination = new URL('/app-order/open', origin);
  try {
    if (request.headers.get('origin') !== origin) return new Response(null, { status: 403 });
    const form = await request.formData();
    const token = form.get('token');
    const outletId = form.get('outletId');
    const api = (process.env.API_URL ?? 'http://hotelqrportal-api:3001').replace(/\/$/, '');
    const response = await fetch(api + '/api/v1/session/app-order', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'accept-language': request.headers.get('accept-language') ?? 'en',
      },
      body: JSON.stringify({ token, outletId }),
      cache: 'no-store',
    });
    if (response.ok) {
      const session = SessionResponseSchema.parse(await response.json());
      const next = NextResponse.redirect(new URL('/menu', origin), 303);
      next.cookies.set('sid', session.guestSessionToken, {
        httpOnly: true,
        secure: protocol === 'https',
        sameSite: 'lax',
        path: '/',
        maxAge: 86400,
      });
      next.headers.set('Cache-Control', 'no-store');
      return next;
    }
  } catch {
    return NextResponse.redirect(destination, 303);
  }
  return NextResponse.redirect(destination, 303);
}
