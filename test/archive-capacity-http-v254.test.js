'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
test('archive capacity HTTP route requires viewer credentials and rejects writes',async()=>{
 process.env.VIEWER_PASSPHRASE='fixture-archive-viewer-only';
 const {server}=require('../server');
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 try{
  const base='http://127.0.0.1:'+server.address().port;
  for(const headers of [{},{'x-viewer-passphrase':'incorrect'}])assert.equal((await fetch(base+'/api/archive-capacity',{headers})).status,401);
  const headers={'x-viewer-passphrase':process.env.VIEWER_PASSPHRASE};
  const r=await fetch(base+'/api/archive-capacity',{headers});assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');
  assert.deepEqual(await r.json(),{status:'DISABLED',report:null,research_only:true,archive_activation:false,deletion_authorized:false});
  assert.equal((await fetch(base+'/api/archive-capacity',{method:'POST',headers})).status,405);
  const page=await fetch(base+'/archive-capacity.html');assert.equal(page.status,200);assert.match(await page.text(),/Intelligent archive capacity/);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
