import { NextRequest, NextResponse } from 'next/server';
import { SessionResponseSchema } from '@hotelqr/contracts';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, context: { params: Promise<{ ref: string }> }) {
  const apiOrigin = (process.env.API_URL ?? 'http://hotelqrportal-api:3001').replace(/\/$/, '');
  const browserOrigin = externalOrigin(request);
  try {
    const exchange = await fetch(`${apiOrigin}/api/v1/session`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'accept-language': request.headers.get('accept-language') ?? 'en',
        'x-forwarded-for':
          request.headers.get('x-forwarded-for') ??
          request.headers.get('cf-connecting-ip') ??
          request.headers.get('x-real-ip') ??
          '0.0.0.0',
      },
      body: JSON.stringify({ qrToken: (await context.params).ref }),
      cache: 'no-store',
    });

    if (!exchange.ok) {
      return NextResponse.redirect(new URL('/scan-error?reason=invalid', browserOrigin), 303);
    }
    const parsed = SessionResponseSchema.safeParse(await exchange.json());
    if (!parsed.success) {
      return NextResponse.redirect(new URL('/scan-error?reason=unavailable', browserOrigin), 303);
    }

    const response = NextResponse.redirect(
      new URL(
        request.nextUrl.searchParams.get('next') === 'designs' ? '/designs' : '/menu',
        browserOrigin,
      ),
      303,
    );
    response.cookies.set('sid', parsed.data.guestSessionToken, {
      httpOnly: true,
      secure: browserOrigin.startsWith('https://'),
      sameSite: 'lax',
      path: '/',
      maxAge: 24 * 60 * 60,
    });
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch {
    return NextResponse.redirect(new URL('/scan-error?reason=unavailable', browserOrigin), 303);
  }
}

function externalOrigin(request: NextRequest) {
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost ?? request.headers.get('host') ?? request.nextUrl.host;
  const forwardedProtocol = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const protocol = forwardedProtocol ?? request.nextUrl.protocol.replace(':', '') ?? 'https';
  return `${protocol}://${host}`;
}
