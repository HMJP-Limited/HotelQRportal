import { NextRequest, NextResponse } from 'next/server';
import { GuestDesignSchema } from '@hotelqr/contracts';

/** Presentation-only preview. Session, menu, prices and orders retain their normal API rules. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ design: string }> },
) {
  const { design } = await params;
  if (design !== 'hotel' && !GuestDesignSchema.safeParse(design).success)
    return new NextResponse('Unknown design', { status: 404 });
  const response = new NextResponse(null, { status: 303, headers: { Location: '/menu' } });
  if (design === 'hotel') response.cookies.delete('hotelqr-design-preview');
  else
    response.cookies.set('hotelqr-design-preview', design, {
      httpOnly: true,
      sameSite: 'lax',
      secure: (request.headers.get('x-forwarded-proto') ?? request.nextUrl.protocol).startsWith(
        'https',
      ),
      path: '/',
      maxAge: 3600,
    });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
