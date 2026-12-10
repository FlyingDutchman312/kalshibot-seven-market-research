'use strict';
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {canonical}=require('../research-archive-v253');
const assets=['BTC','BNB','ETH','SOL','XRP','GOLD','SILVER'];
const lowerMs=Date.parse('2026-11-01T00:00:00Z'),cutoffMs=lowerMs+86400000;
const state={version:2,lowerMs,cutoffMs,nextAsset:0,cursors:Object.fromEntries(assets.map(a=>[a,''])),completed:Object.fromEntries(assets.map(a=>[a,false]))};
function sql(s,l){
 const literal=JSON.stringify(s).replaceAll("'","''");
 return execFileSync('psql',['-X','-At','-v','ON_ERROR_STOP=1','-c',"select mc_archive_v254.canonical_job('"+literal+"'::jsonb,"+l+")"],{encoding:'utf8'}).trim();
}
let count=0;
for(const [i,symbol] of assets.entries())for(const limit of [1,100])for(const afterId of ['', 'quote:KX'+symbol+'15M-TEST:123']){
 const s={...state,nextAsset:i,cursors:{...state.cursors,[symbol]:afterId}};
 const expected=createHash('sha256').update(canonical({symbol,lowerMs,cutoffMs,afterId,limit})).digest('hex');
 assert.equal(sql(s,limit),expected);count++;
}
for(const [s,l] of [[state,0],[state,101],[{...state,version:1},100],[{...state,nextAsset:7},100],[{...state,lowerMs:lowerMs+1},100],[{...state,completed:{...state.completed,BTC:true}},100],[{...state,cursors:{...state.cursors,BTC:'quote:KXETH15M-TEST:1'}},100]]){
 assert.equal(sql(s,l),'');count++;
}
console.log('Canonical job cross-language assertions passed:',count);
