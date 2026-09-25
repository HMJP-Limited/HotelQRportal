import { createServer, request } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';

if (process.env.HOTELQR_DOCS_FIXTURES !== '1')
  throw new Error('Documentation fixture opt-in required');
const root = resolve('apps/mobile/docs-web');
const types = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};
createServer(async (req, res) => {
  const pathname = new URL(req.url ?? '/', 'http://hotelqr-docs-mobile:3003').pathname;
  if (pathname.startsWith('/api/')) {
    const upstream = request(
      {
        hostname: 'hotelqr-docs-api',
        port: 3001,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: 'hotelqr-docs-api:3001' },
      },
      (reply) => {
        res.writeHead(reply.statusCode ?? 502, reply.headers);
        reply.pipe(res);
      },
    );
    upstream.on('error', () => {
      res.writeHead(502);
      res.end('Fixture API unavailable');
    });
    req.pipe(upstream);
    return;
  }
  const file = resolve(root, `.${decodeURIComponent(pathname === '/' ? '/index.html' : pathname)}`);
  if (!file.startsWith(root + sep)) {
    res.writeHead(403);
    res.end();
    return;
  }
  try {
    let body = await readFile(file);
    if (extname(file) === '.html') {
      body = Buffer.from(
        body
          .toString()
          .replace(
            '<body>',
            '<body><div style="position:fixed;top:0;left:0;right:0;z-index:99999;background:#172b37;color:white;padding:8px;font:11px system-ui;text-align:center">DOCUMENTATION WEB PREVIEW · NOT ANDROID/iOS DEVICE EVIDENCE</div><style>body{padding-top:36px!important}</style>',
          ),
      );
    }
    res.writeHead(200, {
      'Content-Type': types[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
}).listen(3003, '0.0.0.0', () =>
  console.log('Documentation mobile web preview listening on hotelqr-docs-mobile:3003'),
);
