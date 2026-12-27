// Run with Node against the staged Legacy directory before signing.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {randomBytes} = require('node:crypto');
const stage = path.resolve(process.argv[2]);
const {openVault} = require(path.join(stage,'vault.cjs'));
const {prepare} = require(path.join(stage,'legacy.cjs'));
(async()=>{
  assert.equal(require(path.join(stage,'package.json')).legacy,true);
  let intercept;
  const ses = {protocol: {interceptBufferProtocol: (_, cb) => { intercept = cb; }}};
  await prepare(ses, 'https://localhost');
  ses.protocol.handle('https', async req => {
    assert.equal(req.url, 'https://localhost/test');
    assert.equal(req.method, 'POST');
    assert.deepEqual(await req.clone().json(), {test: 1});
    assert.equal(Buffer.from(await req.arrayBuffer()).toString(), '{"test":1}');
    const res = new Response(Buffer.from('{"ok":true}'), {
      status: 201, headers: { 'content-type': 'application/json' },
    });
    assert.deepEqual(await res.clone().json(), {ok:true});
    return res;
  });
  const response = await new Promise(done => intercept({
    url: 'https://localhost/test', method: 'POST',
    headers: {'Content-Type': 'application/json'},
    uploadData: [{bytes: Buffer.from('{"test":1}')}],
  }, done));
  assert.equal(response.statusCode, 201);
  assert.equal(response.headers['content-type'], 'application/json');
  assert.equal(response.data.toString(), '{"ok":true}');
  await assert.rejects(ses.fetch('https://outside.invalid/test'), /Unexpected origin/);
  console.log('PASS Legacy protocol request, cloned response and origin restriction');
  const folder=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'rc-legacy-'));
  const file=path.join(folder,'journal.sqlite');
  const key=randomBytes(32);
  try{
    const original=openVault(file,key);
    original('write','order.1.1','sensitive order');
    original('write','order.2.1','other');
    assert(!fs.readFileSync(file).includes('sensitive order'));
    const after=openVault(file,key);
    assert.deepEqual(after('keys','order.1.'),['order.1.1']);
    assert.equal(after('read','order.1.1'),'sensitive order');
    assert.throws(()=>openVault(file,randomBytes(32))('read','order.1.1'));
    const batch = state => [['print.doc',state],['jobs.operator',state],['auto.event',state]];
    after('printBatch',batch('check output'));
    fs.mkdirSync(file+'.next');
    assert.throws(()=>after('printBatch',batch('submitted')));
    for (const [k,v] of batch('check output')) assert.equal(after('read',k),v);
    assert.throws(()=>after('write','order.1.1','failed write'));
    assert.equal(after('read','order.1.1'),'sensitive order');
    fs.rmdirSync(file+'.next');
    after('printBatch',batch('submitted'));
    const reopened=openVault(file,key);
    for(const [k,v] of batch('submitted')) assert.equal(reopened('read',k),v);
    after('write','order.1.1',null);
    assert.equal(openVault(file,key)('read','order.1.1'),null);
    fs.writeFileSync(file+'-wal','pending');
    assert.throws(()=>openVault(file,key),/recovery/);
    console.log('PASS Legacy encrypted restart, key isolation, failed write, delete and WAL protection');
  } finally {fs.rmSync(folder,{force:true,recursive:true});}
})();
