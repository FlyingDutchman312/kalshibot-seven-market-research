'use strict';
// Offline composition boundary. Authentication must validate the token and derive
// the UUID server-side; never construct this principal from request body fields.
const SQL='select mc_archive_v254.gateway_upload_allowed($1::uuid,$2,$3,$4,$5,$6) as value';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function createGatewayAuthority({client,enabled=false}={}){
 if(enabled!==true||typeof client?.query!=='function')throw Error('Gateway authority disabled or incomplete');
 async function authorize(principal,e={}){
  if(principal?.authenticated!==true||principal.role!=='archive-uploader'||!uuid(principal.id))return false;
  if(!digest(e.jobId)||!Number.isSafeInteger(e.fence)||e.fence<1||typeof e.name!=='string'||!/^v1\/[a-f0-9]{64}\.(jsonl\.gz|manifest\.json)$/.test(e.name)||!Number.isSafeInteger(e.bytes)||e.bytes<1||e.bytes>(e.name.endsWith('.manifest.json')?65536:8454144)||!digest(e.sha256))return false;
  if(e.name.endsWith('.manifest.json')&&e.name.slice(3,67)!==e.sha256)return false;
  const r=await client.query(SQL,[principal.id,e.fence,e.jobId,e.name,e.bytes,e.sha256]);
  if(r?.rows?.length!==1||typeof r.rows[0].value!=='boolean')throw Error('Invalid gateway authorization response');
  return r.rows[0].value===true;
 }
 return {authorize};
}
module.exports={createGatewayAuthority,SQL};
