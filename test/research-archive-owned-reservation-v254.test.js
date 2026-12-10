'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createOwnedReservationAuthority,SQL}=require('../research-archive-owned-reservation-v254');
function fixture(){
 const jobId='a'.repeat(64),prefix='v1/'+'b'.repeat(64),lease={fence:7};
 const objects=[{name:prefix+'.jsonl.gz',bytes:100,sha256:'c'.repeat(64)},{name:prefix+'.manifest.json',bytes:20,sha256:'b'.repeat(64)}];
 const request={jobId,prefix,lease,objects,bytes:120},calls=[];
 const values={state:{revision:2},reserve:true,assert:true};
 const client={query:async(sql,args)=>{const key=Object.keys(SQL).find(k=>SQL[k]===sql);assert.ok(key);calls.push([key,args]);return {rows:[{value:values[key]}]};}};
 const authority=createOwnedReservationAuthority({client,enabled:true});
 const objectRequest={reservationId:jobId,jobId,lease,object:objects[0]};
 return {jobId,prefix,lease,objects,request,calls,values,client,authority,objectRequest};
}
test('reservation authority disabled by default',()=>{const f=fixture();assert.throws(()=>createOwnedReservationAuthority({client:f.client}),/disabled/);assert.throws(()=>createOwnedReservationAuthority({enabled:true}),/incomplete/);});
test('canonical reservation delegates exact object identity and bytes to database',async()=>{const f=fixture();assert.deepEqual(await f.authority.reserve(f.request),{approved:true,id:f.jobId,jobId:f.jobId,prefix:f.prefix,bytes:120});assert.deepEqual(f.calls,[['state',[7]],['reserve',[7,2,f.jobId,100,f.prefix,100,20,'c'.repeat(64),'b'.repeat(64)]]]);});
test('invalid reservation requests fail before database access',async()=>{const f=fixture();for(const patch of [{jobId:'bad'},{lease:{fence:0}},{prefix:'bad'},{bytes:121},{objects:[f.objects[0]]},{objects:[f.objects[0],f.objects[0]]},{objects:[{...f.objects[0],bytes:8454145},f.objects[1]]},{objects:[f.objects[0],{...f.objects[1],sha256:'d'.repeat(64)}]}])assert.deepEqual(await f.authority.reserve({...f.request,...patch}),{approved:false});assert.deepEqual(f.calls,[]);});
test('missing state or invalid revision blocks reservation',async()=>{for(const value of [null,{revision:-1},{revision:'2'}]){const f=fixture();f.values.state=value;assert.deepEqual(await f.authority.reserve(f.request),{approved:false});assert.deepEqual(f.calls,[['state',[7]]]);}});
test('database refusal cannot authorize upload',async()=>{const f=fixture();f.values.reserve=false;assert.deepEqual(await f.authority.reserve(f.request),{approved:false});});
test('object assertion passes exact fenced identity to restricted function',async()=>{const f=fixture();assert.equal(await f.authority.assertReserved(f.objectRequest),true);assert.deepEqual(f.calls,[['assert',[7,f.jobId,f.objects[0].name,100,f.objects[0].sha256]]]);f.values.assert=false;assert.equal(await f.authority.assertReserved(f.objectRequest),false);});
test('invalid object assertions rejected locally',async()=>{const f=fixture();for(const patch of [{reservationId:'d'.repeat(64)},{lease:{fence:0}},{object:{...f.objects[0],name:'../bad'}},{object:{...f.objects[0],bytes:0}},{object:{...f.objects[0],sha256:'bad'}}])assert.equal(await f.authority.assertReserved({...f.objectRequest,...patch}),false);assert.deepEqual(f.calls,[]);});
test('malformed database response throws rather than approving',async()=>{const f=fixture();f.client.query=async()=>({rows:[]});await assert.rejects(f.authority.reserve(f.request),/Invalid reservation response/);await assert.rejects(f.authority.assertReserved(f.objectRequest),/Invalid reservation response/);});
