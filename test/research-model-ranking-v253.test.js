'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {rankAccuracy}=require('../research-model-ranking-v253');
const base={symbol:'BTC',seconds:180};
const rows=Array.from({length:10},(_,i)=>({...base,ticker:'KXBTC15M-'+i,eligible:true,quality:'PASS',y:1,p:i<9?.8:.2,b:i<8?.8:.2,challenger:i<8?.7:.3,priceAware:i<7?.8:.2,marketResidual:i<6?.8:.2,regimeAware:i<5?.8:.2}));
test('dense ranks retain all ties in top three',()=>{const r=rankAccuracy({...base,rows});assert.deepEqual(r.results.filter(x=>x.retainForResearch).map(x=>x.model).sort(),['b','challenger','p','priceAware']);assert.equal(r.n,10);assert.equal(r.allSixModels,true);assert.equal(r.promotionEnabled,false);});
test('missing probability and duplicate market excluded across all models',()=>{const r=rankAccuracy({...base,rows:[...rows,{...rows[0]}].map((x,i)=>i===1?{...x,b:null}:x)});assert.equal(r.n,8);assert.ok(r.results.every(x=>x.n===8));});
test('empty cohort has no ranks or retained candidates',()=>{const r=rankAccuracy({...base,rows:[]});assert.ok(r.results.every(x=>x.accuracyRank===null&&!x.retainForResearch));});
test('partial model scope explicitly identified',()=>{const r=rankAccuracy({...base,rows,models:['p','b']});assert.equal(r.allSixModels,false);assert.throws(()=>rankAccuracy({...base,rows,models:['p','p']}));});
