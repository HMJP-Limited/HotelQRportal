// Run inside the application network, or pass the two public portal origins.
const origins = process.argv.slice(2);
if (!origins.length) {
  origins.push('http://hotelqrportal-staff:3002', 'http://hotelqrportal-superadmin:3003');
}
for (const origin of origins) {
  const page = await fetch(new URL('/login', origin));
  if (page.status !== 200 || !page.headers.get('content-type')?.includes('text/html')) {
    throw new Error(`${origin}: login page not served`);
  }
  const html = await page.text();
  const assets = [...html.matchAll(/(?:src|href)="([^" ]+\.(?:js|css)[^" ]*)"/g)];
  if (!assets.length) throw new Error(`${origin}: missing bundled assets`);
  for (const [, path] of assets) {
    const asset = await fetch(new URL(path, origin));
    if (!asset.ok || asset.headers.get('content-type')?.includes('text/html')) {
      throw new Error(`${origin}: invalid asset response for ${path}`);
    }
  }
  for (const [path, status, options] of [
    ['/api/v1/auth/setup/status', 200],
    ['/api/v1/superadmin/overview', 401],
    ['/api/v1/staff/appearance', 401],
    [
      '/api/v1/staff/appearance',
      401,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ theme: 'graphite_night' }),
      },
    ],
    ['/api/v1/__route_smoke_missing__', 404],
    [
      '/api/v1/auth/login',
      400,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      },
    ],
  ]) {
    const response = await fetch(new URL(path, origin), options);
    if (
      response.status !== status ||
      !response.headers.get('content-type')?.includes('application/json')
    ) {
      throw new Error(
        `${origin}${path}: expected JSON ${status}, got ${response.status} ${response.headers.get('content-type')}`,
      );
    }
    const data = await response.json();
    if (path.endsWith('/setup/status') && typeof data.setupAvailable !== 'boolean') {
      throw new Error(`${origin}: unexpected setup response shape`);
    }
    console.log(`${origin}${path}: JSON ${status} OK`);
  }
  console.log(`${origin}: login page and bundled assets OK`);
}
