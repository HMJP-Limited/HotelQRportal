const http = require('node:http');
const fs = require('node:fs');
const { pipeline } = require('node:stream');

function downloadName(version, autoSetup = false) {
  const match = /^(\d+\.\d+\.\d+)(?:-rc\.(\d+|48\.(?:[1-9]|[1-9][0-9]|10[0-9]|11[0-9]|12[0-9]|13[0-9]|14[0-9]|15[0-9]|16[0-9]|17[0-9]|18[0-9]|19[0-9]|20[0-9]|21[0-9]|22[0-9]|23[0-9]|24[0-9]|25[0-9]|26[0-9]|27[0-9]|28[0-9]|29[0-9]|30[0-9]|31[0-9]|32[0-9]|33[0-9]|34[0-9]|35[0-9]|36[0-9]|37[0-9]|38[0-9]|39[01])))?(-legacy)?$/.exec(version);
  if (!match || (autoSetup && !match[3])) throw Error('Unsupported POS version');
  const label = match[2] ? 'RC' + match[2] : 'v' + match[1];
  const edition = match[3]
    ? 'Legacy-' + (autoSetup ? 'AutoSetup' : 'Update') + '-Windows7-SP1'
    : 'Standard-Windows10-11';
  return 'HotelQR-POS-' + label + '-' + edition + '-x64.exe';
}

function origin(directory) {
  return http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
    if (req.url === '/health')
      return res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end('HotelQR Updates OK\n');
    const match = /^\/(windows|downloads)\/([a-f0-9]{64})(?:\.exe|\/(HotelQR-POS-[A-Za-z0-9.-]{1,100}-x64\.exe))$/.exec(req.url);
    if (!match || (match[3] && match[1] !== 'downloads')) return res.writeHead(404).end();
    const base = directory + '/' + match[2];
    try {
      const file = base + '.exe';
      const remote = fs.existsSync(base + '.remote');
      const stat = remote ? { isFile: () => true, size: Number(await fs.promises.readFile(base + '.remote','utf8')) } : await fs.promises.stat(file);
      if (!Number.isSafeInteger(stat.size) || stat.size <= 0) return res.writeHead(503).end();
      if (!stat.isFile()) return res.writeHead(404).end();
      // Keep updater URLs and byte hashes unchanged. The manual route has a
      // separate cache key. Only serve the name approved for this digest.
      if (match[1] === 'downloads') {
        const name = (await fs.promises.readFile(base + '.name', 'utf8')).trim();
        if ((match[3] && name !== match[3]) || !/^HotelQR-POS-[A-Za-z0-9.-]{1,100}-x64\.exe$/.test(name))
          return res.writeHead(404).end();
        res.setHeader('Content-Disposition', 'attachment; filename="' + name + '"');
      }
      if(remote && req.method==='GET'){
        const job=http.get({socketPath:directory+'/delivery.sock',path:'/'+match[2],agent:false},response=>{
          if(response.statusCode!==200||Number(response.headers['content-length'])!==stat.size){
            response.resume();
            return res.writeHead(503,{'Cache-Control':'no-store','Retry-After':'30'}).end();
          }
          res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':stat.size,'Cache-Control':'public, max-age=31536000, immutable'});
          pipeline(response,res,()=>{});
        });
        job.setTimeout(110000,()=>job.destroy());
        job.on('error',()=>{if(!res.headersSent)res.writeHead(503,{'Cache-Control':'no-store'}).end();else res.destroy()});
        res.on('close',()=>job.destroy());
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': stat.size,
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
      if (req.method === 'HEAD') return res.end();
      pipeline(fs.createReadStream(file), res, () => {});
    } catch {
      res.writeHead(404).end();
    }
  });
}
if (require.main === module) origin('/artifacts').listen(8080);
module.exports = { origin, downloadName };
