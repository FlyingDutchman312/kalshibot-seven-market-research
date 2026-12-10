'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
test('expanded coverage endpoint requires viewer authorization and rejects unknown markets and writes',async()=>{
 const previous={...process.env},keys=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SECRET_KEY','SQLITE_PATH','VIEWER_PASSPHRASE','MC_RESEARCH_SUPABASE_KEY','MC_RESEARCH_EMAIL','MC_RESEARCH_PASSWORD'];
 for(const k of keys)delete process.env[k];process.env.SQLITE_PATH=':memory:';process.env.VIEWER_PASSPHRASE='integration-test-only';
 const {server,store}=require('../server');
 try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
  const url=base+'/api/expanded-coverage?symbol=BTC',headers={'x-viewer-passphrase':'integration-test-only'};
  assert.equal((await fetch(url)).status,401);assert.equal((await fetch(url,{headers:{'x-viewer-passphrase':'incorrect'}})).status,401);
  assert.equal((await fetch(url,{method:'POST',headers})).status,405);
  assert.equal((await fetch(base+'/api/expanded-coverage?symbol=DOGE',{headers})).status,400);
  const res=await fetch(url,{headers});assert.equal(res.status,200);const j=await res.json();
  assert.equal(j.symbol,'BTC');assert.equal(j.checkpoints.length,39);assert.equal(j.observed,0);assert.equal(j.complete,false);assert.equal(j.ordersEnabled,false);assert.equal(j.calibration.qualified,false);
  assert.ok(j.calibration.checkpoints.every(c=>!Object.hasOwn(c,'rows')));
  const rankings=base+'/api/registry-rankings?symbol=BTC';
  assert.equal((await fetch(rankings)).status,401);
  assert.equal((await fetch(rankings,{method:'POST',headers})).status,405);
  assert.equal((await fetch(base+'/api/registry-rankings?symbol=DOGE',{headers})).status,400);
  assert.equal((await fetch(rankings,{headers})).status,503);
  const health=await (await fetch(base+'/api/health')).json();assert.equal(health.version,require('../package.json').version);assert.equal(health.orders_enabled,false);
  const page=await fetch(base+'/');assert.equal(page.status,200);assert.match(await page.text(),/id="expandedCoverage"/);
  const script=await fetch(base+'/app.js');assert.equal(script.status,200);assert.match(await script.text(),/api\/expanded-coverage/);
 }finally{await new Promise(resolve=>server.close(resolve));store.db?.close();for(const k of keys){if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];}}
});
test('expanded dashboard elements and request guards are wired',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8'),js=fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8');
 for(const id of ['refreshExpanded','expandedStatus','expandedMarkets','expandedPositions','expandedCount','expandedBytes','expandedRows','expandedDays'])assert.ok(html.includes('id="'+id+'"'));
 for(const id of ['loadRegistry','registryStatus','registrySlip','registryAccuracy','registryProfit'])assert.ok(html.includes('id="'+id+'"'));
 assert.match(js,/api\/registry-rankings/);assert.match(js,/registryRequest/);
 assert.match(js,/epoch!==researchEpoch/);assert.match(js,/symbol!==requested/);assert.match(js,/refreshExpanded.*addEventListener/);
});
