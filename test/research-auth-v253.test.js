'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createResearchRead}=require('../research-dataset-cli-v253');
const uid='5703bec2-005b-4e39-93b0-a8c811328f6d';
const cfg={url:'https://wijqcnecsdznquqsbhth.supabase.co',key:'sb_publishable_fixture',email:'research@example.invalid',password:'fixture-password'};
const session={user:{id:uid},access_token:'fixture-token',token_type:'bearer'};
const user={id:uid,role:'authenticated'};
const query=new URLSearchParams({select:'id,kind,symbol,ticker,at,payload',kind:'eq.forward',symbol:'eq.BTC',at:'lte.2026-12-06T00:30:00.000Z',order:'id.asc',limit:'200'}).toString();
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
function transport({login=session,identity=user,loginStatus=200,userStatus=200,rows=[]}={}){
 const calls=[];
 const fetcher=async (url,options)=>{calls.push({url,options});
 if(url===cfg.url+'/auth/v1/token?grant_type=password')return json(login,loginStatus);
 if(url===cfg.url+'/auth/v1/user')return json(identity,userStatus);
 if(url.startsWith(cfg.url+'/rest/v1/mc_records?'))return json(rows);
 throw Error('unexpected endpoint');};
 return {fetcher,calls};
}
test('restricted authentication uses password grant and verifies UID before GET-only reads',async()=>{const t=transport(),read=await createResearchRead({...cfg,fetcher:t.fetcher});assert.deepEqual(await read(query),[]);assert.deepEqual(t.calls.map(c=>c.options.method),['POST','GET','GET']);assert.deepEqual(JSON.parse(t.calls[0].options.body),{email:cfg.email,password:cfg.password});assert.equal(t.calls[0].options.headers.apikey,cfg.key);assert.equal(t.calls[1].options.headers.Authorization,'Bearer fixture-token');assert.equal(t.calls[2].options.headers.Authorization,'Bearer fixture-token');assert.ok(t.calls.every(c=>c.options.redirect==='error'));assert.equal(t.calls[2].options.body,undefined);});
test('privileged keys, other hosts and missing credentials fail before networking',async()=>{for(const patch of [{key:'sb_secret_fixture'},{key:'legacy-token'},{url:'https://other.supabase.co'},{url:cfg.url+'/'},{email:''},{password:''}]){const t=transport();await assert.rejects(createResearchRead({...cfg,...patch,fetcher:t.fetcher}),/credentials/);assert.equal(t.calls.length,0);}});
test('failed password grant exposes no response body or credentials',async()=>{const t=transport({login:{message:'fixture-password fixture-token'},loginStatus:400});await assert.rejects(createResearchRead({...cfg,fetcher:t.fetcher}),e=>e.message==='Restricted research HTTP 400');assert.equal(t.calls.length,1);});
test('unexpected login identity or malformed token fails before user lookup',async()=>{for(const login of [null,{}, {...session,user:{id:'wrong'}},{...session,access_token:''},{...session,token_type:'basic'}]){const t=transport({login});await assert.rejects(createResearchRead({...cfg,fetcher:t.fetcher}),/identity/);assert.equal(t.calls.length,1);}});
test('server verified identity and authenticated role are mandatory',async()=>{for(const identity of [null,{id:'wrong',role:'authenticated'},{id:uid,role:'service_role'}]){const t=transport({identity});await assert.rejects(createResearchRead({...cfg,fetcher:t.fetcher}),/verification/);assert.equal(t.calls.length,2);}});
test('out-of-scope queries are rejected without issuing database requests',async()=>{const t=transport(),read=await createResearchRead({...cfg,fetcher:t.fetcher});for(const [k,v] of [['kind','eq.quote'],['symbol','eq.DOGE'],['at','lte.2026-12-07T00:00:00Z'],['select','*'],['limit','501'],['limit','0'],['order','at.desc'],['id','gte.forward:0'],['or','(kind.eq.quote)']]){const q=new URLSearchParams(query);q.set(k,v);await assert.rejects(read(q.toString()),/query/);}await assert.rejects(read(query+'&kind=eq.outcome'),/query/);assert.equal(t.calls.length,2);});
test('allowed settlement queries and bounded keyset cursor work',async()=>{const t=transport(),read=await createResearchRead({...cfg,fetcher:t.fetcher}),q=new URLSearchParams(query);q.set('kind','eq.outcome');q.set('symbol','eq.SILVER');q.set('limit','500');q.set('id','gt.outcome:KXSILVER15M-1');assert.deepEqual(await read(q.toString()),[]);assert.equal(t.calls.length,3);});
test('oversized authentication body and malformed JSON fail closed',async()=>{for(const body of ['x'.repeat(65537),'not-json']){let n=0;await assert.rejects(createResearchRead({...cfg,fetcher:async()=>{n++;return new Response(body);}}));assert.equal(n,1);}});
