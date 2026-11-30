'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {loadScorecard}=require('../bounded-scorecards');
const now='2026-11-30T13:30:00Z',at='2026-11-30T12:00:00Z';
const row=(i)=>({id:'forward:T'+String(i).padStart(4,'0')+':3',ticker:'T'+i,symbol:'BTC',at,payload:{checkpoint:3}});
test('reads bounded keyset pages and only matching outcomes',async()=>{
 const data=Array.from({length:251},(_,i)=>row(i));const calls=[];
 const store={remote:true,request:async(method,query)=>{assert.equal(method,'GET');const q=new URLSearchParams(query);calls.push(q);if(q.get('kind')==='eq.forward'){assert.equal(q.get('at'),'lte.'+now);return q.has('or')?data.slice(250):data.slice(0,250);}
 const tickers=q.get('ticker').slice(4,-1).split(',');assert.ok(tickers.length<=50);return tickers.map(ticker=>({id:'outcome:'+ticker,ticker,symbol:'BTC',at,payload:{verified:true}}));}};
 const v=await loadScorecard(store,'BTC',{now});assert.equal(v.predictions.length,251);assert.equal(v.outcomes.length,251);assert.equal(v.metadata.possibly_truncated,false);assert.match(calls[1].get('or'),/id.gt.forward:T0249:3/);assert.equal(v.metadata.requests,8);
});
test('cap is disclosed',async()=>{const store={remote:true,request:async(m,q)=>new URLSearchParams(q).get('kind')==='eq.forward'?[row(0)]:[]};const v=await loadScorecard(store,'BTC',{now,limit:1});assert.equal(v.metadata.possibly_truncated,true);});
test('duplicate page fails closed',async()=>{const store={remote:true,request:async()=>Array.from({length:250},(_,i)=>row(i))};await assert.rejects(loadScorecard(store,'BTC',{now}),/repeated forward/);});
test('failed outcome request rejects entire report',async()=>{const store={remote:true,request:async(m,q)=>{if(new URLSearchParams(q).get('kind')==='eq.forward')return [row(0)];throw new Error('timeout');}};await assert.rejects(loadScorecard(store,'BTC',{now}),/timeout/);});
test('invalid or foreign outcomes rejected',async()=>{const store={remote:true,request:async(m,q)=>new URLSearchParams(q).get('kind')==='eq.forward'?[row(0)]:[{...row(1),symbol:'ETH'}]};await assert.rejects(loadScorecard(store,'BTC',{now}),/Invalid outcome/);});
test('empty forward window makes no outcome requests',async()=>{let count=0;const store={remote:true,request:async()=>{count++;return [];}};const v=await loadScorecard(store,'BTC',{now});assert.equal(count,1);assert.equal(v.outcomes.length,0);});
