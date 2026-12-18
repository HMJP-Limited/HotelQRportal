const http = require('node:http');
const fs = require('node:fs');
const { pipeline } = require('node:stream');
http
  .createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
    if (req.url === '/health')
      return res
        .writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' })
        .end('HotelQR Updates OK\n');
    if (!/^\/windows\/[a-f0-9]{64}\.exe$/.test(req.url)) return res.writeHead(404).end();
    const file = '/artifacts/' + req.url.slice(9);
    fs.stat(file, (error, s) => {
      if (error || !s.isFile()) return res.writeHead(404).end();
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': s.size,
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
      if (req.method === 'HEAD') return res.end();
      pipeline(fs.createReadStream(file), res, () => {});
    });
  })
  .listen(8080);
