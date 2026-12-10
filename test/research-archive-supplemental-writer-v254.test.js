'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createSupplementalWriter,SQL}=require('../research-archive-supplemental-writer-v254');
function fixture(){
 const calls=[],lease={fence:7},review={reviewSha256:'a'.repeat(64),planSha256:'b'.repeat(64),symbol:'BTC',lowerMs:0,upperMs:86400000,afterId:'',lastId:'quote:KXBTC15M-TEST:1',matched:0,candidates:[{id:'quote:KXBTC15M-TEST:1',recordSha256:'c'.repeat(64),payload:{secret:'not stored'}}],pageComplete:true};
 const client={query:async(sql,args)=>{calls.push([sql,args]);return {rows:[{value:true}]};}};
 const writer=createSupplementalWriter({client,enabled:true});
 return {calls,lease,review,client,writer};
}
test('writer disabled by default',()=>{assert.throws(()=>createSupplementalWriter(),/disabled/);assert.throws(()=>createSupplementalWriter({enabled:true}),/incomplete/);});
test('writer uses parameterized SQL and strips payload fields',async()=>{const f=fixture();assert.equal(await f.writer.recordSupplementalReview(f.review,f.lease),true);const args=f.calls[0][1];assert.equal(f.calls[0][0],SQL);assert.deepEqual(args,[7,f.review.reviewSha256,f.review.planSha256,'BTC',0,86400000,'',f.review.lastId,0,JSON.stringify([{id:f.review.lastId,recordSha256:'c'.repeat(64)}]),true]);});
test('invalid fence or oversized batch never reaches database',async()=>{const f=fixture();await assert.rejects(f.writer.recordSupplementalReview(f.review,{fence:0}),/Invalid/);await assert.rejects(f.writer.recordSupplementalReview({...f.review,candidates:Array(101).fill(f.review.candidates[0])},f.lease),/Invalid/);assert.deepEqual(f.calls,[]);});
test('database refusal remains false and malformed replies reject',async()=>{const f=fixture();f.client.query=async()=>({rows:[{value:false}]});assert.equal(await f.writer.recordSupplementalReview(f.review,f.lease),false);for(const v of [{rows:[]},{rows:[{value:'true'}]}]){f.client.query=async()=>v;await assert.rejects(f.writer.recordSupplementalReview(f.review,f.lease),/Invalid supplemental writer response/);}});
