const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {publish}=require('./box-publish.cjs');
test('activate only after package and manifest verification and never write a local executable',t=>{
 const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'box-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const key=crypto.createHash('sha256').update('payload').digest('hex'),out=path.join(root,'out');
 fs.mkdirSync(out);fs.writeFileSync(path.join(root,key+'.exe'),'payload');fs.writeFileSync(path.join(root,key+'.name'),'HotelQR-POS-Standard-x64.exe');
 const objects=new Map(),box={list:()=>new Set(),put:(p,h,d)=>objects.set(p,crypto.createHash('sha256').update(typeof d==='number'?fs.readFileSync(d):d).digest('hex')),sum:([p])=>[objects.get(p)]};
 assert.throws(()=>publish(root,out,{...box,sum:()=>['bad']},true));
 assert.deepEqual(fs.readdirSync(out),[]);
 publish(root,out,box,true);
 assert.equal(fs.readFileSync(path.join(out,key+'.remote'),'utf8'),'7');
 assert.equal(fs.existsSync(path.join(out,key+'.exe')),false);
});
