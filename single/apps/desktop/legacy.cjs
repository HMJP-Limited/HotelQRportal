// Electron 22 ships Node 16. Keep these compatibility adapters out of Standard.
const fs = require('node:fs');
const https = require('node:https');
const cookies = require('set-cookie-parser');
const { Response, Request } = require('node-fetch');
let SQL;
class DatabaseSync {
  constructor(file) {
    this.file = file;
    if (['-wal','-journal'].some(ext=>fs.existsSync(file+ext)&&fs.statSync(file+ext).size))
      throw Error('Outstanding SQLite recovery required');
    this.reload();
  }
  reload() {
    this.db = new SQL.Database(fs.existsSync(this.file) ? fs.readFileSync(this.file) : undefined);
  }
  // SQL.js operates in memory. Publish only a flushed, complete SQLite snapshot.
  write(sql, params) {
    const tmp = this.file + '.next';
    try {
      this.db.run(sql, params);
      const bytes = this.db.export();
      fs.rmSync(tmp, {force:true});
      const fd = fs.openSync(tmp,'wx',0o600);
      try {fs.writeFileSync(fd,bytes); fs.fsyncSync(fd);} finally {fs.closeSync(fd);}
      fs.renameSync(tmp,this.file);
    } catch (e) {
      this.db.close();
      this.reload();
      throw e;
    }
  }
  exec(sql) {this.write(sql.replace('journal_mode=WAL','journal_mode=DELETE'));}
  prepare(sql) {
    const all=(...args)=>{
      const s=this.db.prepare(sql);
      try {
        s.bind(args);
        const rows=[];
        while(s.step()) rows.push(s.getAsObject());
        return rows;
      } finally {s.free();}
    };
    return {get:(...args)=>all(...args)[0], all, run:(...args)=>this.write(sql,args)};
  }
}

async function send(ses,origin,input,init={}) {
  const request = typeof input === 'string' ? new Request(input,init) : input;
  const {url,method}=request;
  const local=new URL(url).origin===origin;
  if (!local && (method!=='GET'||request.destination!=='image')) throw Error('Unexpected origin');
  const headers={'user-agent':ses.getUserAgent(),'accept-encoding':'identity'};
  request.headers.forEach((value,k)=>{
    if (local && !/^(?:cookie|host|connection|transfer-encoding|content-length|accept-encoding|user-agent|proxy-.*)$/i.test(k)) headers[k]=value;
  });
  const sessionCookies=local && init.credentials!=='omit';
  if(sessionCookies) headers.cookie=(await ses.cookies.get({url})).map(c=>c.name+'='+c.value).join('; ');
  const body=request.body?Buffer.from(await request.arrayBuffer()):null;
  if(body) headers['content-length']=String(body.length);
  return new Promise((resolve,reject)=>{
    const req=https.request(url,{method,headers,signal:init.signal,timeout:65000,minVersion:'TLSv1.2'},res=>{
      const chunks=[];
      let size=0;
      res.on('error',reject);
      res.on('data',b=>{
        size+=b.length;
        if(size>64000000) res.destroy(Error('Response too large'));
        else chunks.push(b);
      });
      res.on('end',async()=>{
        try {
          const status=res.statusCode;
          if(status>=300&&status<400&&status!==304) throw Error('Unexpected redirect');
          if(sessionCookies) for(const c of cookies.parse(res.headers['set-cookie']||[],{decodeValues:false})) {
            if(!c.name.startsWith('hqr_')) continue;
            const expirationDate=c.maxAge!=null ? Date.now()/1000+c.maxAge : c.expires?.getTime()/1000;
            await ses.cookies.set({url,name:c.name,value:c.value,path:c.path||'/',secure:true,httpOnly:!!c.httpOnly,
              sameSite:c.sameSite?.toLowerCase()==='strict'?'strict':'lax',
              ...(expirationDate!=null?{expirationDate}:{})});
          }
          const h={...res.headers};
          for(const k of ['set-cookie','connection','transfer-encoding','content-length','keep-alive']) delete h[k];
          resolve(new Response([204,205,304].includes(status)||method==='HEAD'?null:Buffer.concat(chunks),{status,headers:h}));
        }catch(e){reject(e);}
      });
    });
    req.on('timeout',()=>req.destroy(Error('Request timed out')));
    req.on('error',reject);
    req.end(body);
  });
}
async function prepare(ses,origin) {
  SQL=await require('./sql-asm.js')();
  globalThis.Response=Response;
  ses.fetch=(input,init)=>send(ses,origin,input,init);
  ses.protocol.handle=(scheme,handler)=>{
    ses.protocol.interceptBufferProtocol(scheme, async (raw,done)=>{
      try {
        const parts=(raw.uploadData||[]).map(part=>{
          if (!part.bytes) throw Error('Unsupported file upload');
          return part.bytes;
        });
        const req=new Request(raw.url,{method:raw.method,headers:raw.headers,
          ...(parts.length?{body:Buffer.concat(parts)}:{})});
        Object.defineProperty(req,'destination',{value:req.headers.get('sec-fetch-dest')||
          (req.headers.get('accept')?.includes('image/')?'image':'')});
        const r=await handler(req);
        if (!r.status) return done({error:-2});
        const data=Buffer.from(await r.arrayBuffer());
        done({statusCode:r.status,headers:Object.fromEntries(r.headers),data});
      } catch(e) {console.warn('POS request failed', e.name);done({error:-2});}
    });
  };
}
module.exports={prepare,DatabaseSync,send};
