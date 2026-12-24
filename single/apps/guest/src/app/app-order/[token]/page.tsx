import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Order from the hotel',
  referrer: 'same-origin',
  robots: { index: false },
};

export default async function AppOrderPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let data: { property: string; outlets: { id: string; name: string }[] } | undefined;
  if (/^[A-Za-z0-9_-]{43}$/.test(token)) {
    const api = (process.env.API_URL ?? 'http://hotelqrportal-api:3001').replace(/\/$/, '');
    const response = await fetch(api + '/api/v1/session/app-order?token=' + token, {
      cache: 'no-store',
    }).catch(() => null);
    if (response?.ok) data = await response.json();
  }
  return (
    <main className="guest-shell commerce-shell" style={{ maxWidth: 600, margin: '56px auto' }}>
      <header>
        <h1>{data?.property ?? 'Order from the hotel'}</h1>
        <p>
          {data?.outlets.length
            ? 'Choose an outlet for pickup.'
            : 'Open ordering again from the Rewards app.'}
        </p>
      </header>
      {!!data?.outlets.length && (
        <form method="post" action="/app-order/start">
          <input type="hidden" name="token" value={token} />
          <label>
            Outlet
            <select name="outletId" required>
              {data.outlets.map((outlet) => (
                <option key={outlet.id} value={outlet.id}>
                  {outlet.name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit">Continue to menu</button>
        </form>
      )}
    </main>
  );
}
