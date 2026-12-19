'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {rotatingAssets}=require('../latency-scheduling');
const {createReader}=require('../public-reader');
test('each asset occupies each queue position over seven cycles',()=>{const a=['BTC','BNB','ETH','SOL','XRP','GOLD','SILVER'];for(let i=0;i<a.length;i++)assert.equal(new Set(a.map((_,c)=>rotatingAssets(a,c)[i])).size,7);assert.equal(a[0],'BTC');});
test('live reads precede queued recovery and preserve spacing and timing',async()=>{let clock=0;const starts=[];const reader=createReader({now:()=>clock,sleep:async ms=>{clock+=ms;},read:async path=>{starts.push([path,clock]);clock+=100;return {ok:true};}});const first=reader.get('/markets/A');const recovery=reader.get('/markets/B');const live=reader.get('/markets/C',{live:true,timing:true});const [, ,result]=await Promise.all([first,recovery,live]);assert.deepEqual(starts,[['/markets/A',0],['/markets/C',750],['/markets/B',1500]]);assert.equal(result.timing.http_duration_ms,100);assert.equal(result.timing.queue_wait_ms,750);assert.deepEqual(result.data,{ok:true});});

const {pollOrder,observedCheckpoint}=require('../latency-scheduling');
const {assessQuote}=require('../quality');
const assets=['BTC','BNB','ETH','SOL','XRP','GOLD','SILVER'];
const now=Date.parse('2026-12-17T20:03:30Z');
const market=age=>({open_time:new Date(now-age).toISOString(),close_time:new Date(now-age+900000).toISOString()});

test('active windows ordered by deadline, with rotation for ties and unknown markets',()=>{
  const cache=new Map([['BTC',{market:market(10000)}],['SOL',{market:market(190000)}],
    ['GOLD',{market:market(230000)}],['SILVER',{market:market(190000)}]]);
  assert.deepEqual(pollOrder(assets,4,cache,now),['GOLD','SILVER','SOL','XRP','BTC','BNB','ETH']);
  assert.deepEqual(pollOrder(assets,4,cache,now+60000),rotatingAssets(assets,4));
});

test('slow storage cannot move observations across either checkpoint boundary',()=>{
  const m=market(0);
  for(const minute of [3,5,7,9,11]){
    const start=now+minute*60000;
    assert.equal(observedCheckpoint(m,start-1,start),null);
    assert.equal(observedCheckpoint(m,start,start+53999),minute);
    assert.equal(observedCheckpoint(m,start,start+54000),null);
    assert.equal(observedCheckpoint(m,start,start+120000),null);
  }
});

test('live arrival during spacing preempts recovery, including coalesced reads',async()=>{
  let clock=0,release;
  const starts=[];
  const r=createReader({now:()=>clock,sleep:ms=>new Promise(resolve=>{
    release=()=>{clock+=ms;resolve();};
  }),read:async path=>{starts.push([path,clock]);return path;}});
  const first=r.get('/markets/A');
  const background=r.get('/markets/B');
  const shared=r.get('/markets/C');
  await first;
  const live=r.get('/markets/C',{live:true,timing:true});
  release();
  assert.deepEqual(await live,{data:'/markets/C',timing:{queue_wait_ms:750,http_duration_ms:0}});
  assert.equal(await shared,'/markets/C');
  release();
  await background;
  assert.deepEqual(starts,[['/markets/A',0],['/markets/C',750],['/markets/B',1500]]);
  assert.equal(r.status().coalesced,1);
});

test('seven simultaneous checkpoint cycles distribute all slots without extra reads',async()=>{
  const cache=new Map(assets.map(s=>[s,{market:market(210000)}]));
  const totals=Object.fromEntries(assets.map(s=>[s,0]));
  for(let cycle=0;cycle<7;cycle++){
    let clock=0;
    const r=createReader({now:()=>clock,sleep:async ms=>{clock+=ms;},read:async()=>{clock+=60;}});
    await Promise.all(pollOrder(assets,cycle,cache,now).map(async s=>{
      const {timing}=await r.get('/markets/'+s,{live:true,timing:true});
      totals[s]+=timing.queue_wait_ms+timing.http_duration_ms;
    }));
    assert.equal(r.status().requests,7);
    assert.equal(clock,4560);
  }
  for(const s of assets)assert.equal(totals[s]/7,2310);
});

test('short HTTP time cannot bypass total duration rejection',()=>{
  const q=assessQuote({...market(210000),status:'active',yes_bid:.49,yes_ask:.5,no_ask:.51},
    {request_started_at:new Date(now-10001).toISOString(),response_received_at:new Date(now).toISOString(),
      request_duration_ms:10001,queue_wait_ms:9941,http_duration_ms:60},now);
  assert.deepEqual(q.quality_reasons,['SLOW_API_RESPONSE']);
  assert.equal(q.queue_wait_ms,9941);
  assert.equal(q.http_duration_ms,60);
});

test('429 stops pending checkpoint and recovery requests through Retry-After',async()=>{
  let clock=0,calls=0;
  const r=createReader({now:()=>clock,read:async()=>{
    if(++calls===1)throw Object.assign(Error('429'),{status:429,retryMs:25000});
    return 'ok';
  }});
  const results=await Promise.allSettled([r.get('/markets/A'),r.get('/markets/B',{live:true}),r.get('/markets/C')]);
  assert.ok(results.every(x=>x.reason.code==='RATE_LIMIT'));
  clock=24999;
  await assert.rejects(r.get('/markets/D',{live:true}),{code:'RATE_LIMIT'});
  assert.equal(calls,1);
  clock++;
  assert.equal(await r.get('/markets/D'),'ok');
});
