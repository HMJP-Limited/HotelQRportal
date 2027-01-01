// Publish only verified release artifacts. The public endpoint receives small pointers only.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {storage}=require('./pos-archive.cjs');
const prefix='TernopilDew/HotelQR-POS-Archive';
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
function put(box,dir,filename,digest,data) {
 const dest=prefix+'/'+dir+'/'+filename;
 if(!box.list(prefix+'/'+dir).has(filename))box.put(dest,digest,data);
 assert.equal(box.sum([dest])[0],digest);
}
function publish(root,origin,box,activate=false){
 const entries=[];
 for(const name of fs.readdirSync(root).filter(n=>n.endsWith('.exe')||n.endsWith('.apk'))){
 const src=path.join(root,name),stat=fs.lstatSync(src);
 assert(stat.isFile()&&stat.size>0&&stat.size<600*1024**2);
 const fd=fs.openSync(src,'r'),h=crypto.createHash('sha256'),b=Buffer.alloc(1024*1024);
 try{
 for(let i=0,n;(n=fs.readSync(fd,b,0,b.length,i));i+=n)h.update(b.subarray(0,n));
 const sha=h.digest('hex');
 const android=name.endsWith('.apk');
 assert(android?/^Hotel(?:QR-Staff|QR-Station|-SKU)-[A-Za-z0-9.-]+\.apk$/.test(name):name===sha+'.exe');
 const title=android?name:fs.readFileSync(path.join(root,sha+'.name'),'utf8').trim();
 assert(!/legacy-autosetup/i.test(title),'Windows 7 Auto Setup is retired');
 assert(android||/^HotelQR-POS-[A-Za-z0-9.-]{1,100}-x64\.exe$/.test(title));
 put(box,'sha256',sha+'.exe',sha,fd);
 entries.push({sha,title,size:stat.size,android});
 }finally{fs.closeSync(fd)}
 }
 assert(entries.length);
 const manifest=JSON.stringify(entries),digest=hash(manifest);
 put(box,'inventory',digest+'.json',digest,manifest);
 if(activate)for(const e of entries){
 for(const [suffix,value] of [['.name',e.title],['.remote',String(e.size)]]){
 const dest=path.join(origin,e.sha+suffix);
 if(fs.existsSync(dest)){assert.equal(fs.readFileSync(dest,'utf8').trim(),value);continue}
 const tmp=dest+'.'+process.pid;
 fs.writeFileSync(tmp,value,{flag:'wx',mode:0o644});fs.chmodSync(tmp,0o644);fs.renameSync(tmp,dest);
 }}
 return entries;
}
if(require.main===module)console.log(JSON.stringify(publish(process.argv[2],'/srv/hotelqr-provisioning/20261218-rc21/artifacts',storage(),process.argv[3]==='--activate')));
module.exports={publish};
