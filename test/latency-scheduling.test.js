'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {rotatingAssets}=require('../latency-scheduling');
const {createReader}=require('../public-reader');
test('each asset occupies each queue position over seven cycles',()=>{const a=['BTC','BNB','ETH','SOL','XRP','GOLD','SILVER'];for(let i=0;i<a.length;i++)assert.equal(new Set(a.map((_,c)=>rotatingAssets(a,c)[i])).size,7);assert.equal(a[0],'BTC');});
test('live reads precede queued recovery and preserve spacing and timing',async()=>{let clock=0;const starts=[];const reader=createReader({now:()=>clock,sleep:async ms=>{clock+=ms;},read:async path=>{starts.push([path,clock]);clock+=100;return {ok:true};}});const first=reader.get('/markets/A');const recovery=reader.get('/markets/B');const live=reader.get('/markets/C',{live:true,timing:true});const [, ,result]=await Promise.all([first,recovery,live]);assert.deepEqual(starts,[['/markets/A',0],['/markets/C',750],['/markets/B',1500]]);assert.equal(result.timing.http_duration_ms,100);assert.equal(result.timing.queue_wait_ms,750);assert.deepEqual(result.data,{ok:true});});
