'use strict';
// Offline quote archive codec. No database writes, deletes or network calls.
const {createHash}=require('node:crypto');
const {gzipSync,gunzipSync}=require('node:zlib');
const {ASSETS,SAFETY}=require('./research-grid-v253');
const VERSION='mc-quote-archive-v1',MAX_ROWS=500,MAX_BYTES=8*1024*1024;
const hash=b=>createHash('sha256').update(b).digest('hex');
const time=s=>typeof s==='string'?Date.parse(s):NaN;
function canonical(v){
 if(v===null||typeof v==='boolean'||typeof v==='string')return JSON.stringify(v);
 if(typeof v==='number'&&Number.isFinite(v))return JSON.stringify(v);
 if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
 if(v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype)return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
 throw Error('Unsupported archive value');
}
function validate(row,cutoff){
 if(!row||Object.keys(row).sort().join(',')!=='at,id,kind,payload,symbol,ticker'||row.kind!=='quote'||!ASSETS.includes(row.symbol)||typeof row.ticker!=='string'||!row.ticker.startsWith('KX'+row.symbol+'15M-')||typeof row.id!=='string'||!row.id.startsWith('quote:'+row.ticker+':')||!Number.isFinite(time(row.at))||time(row.at)>=cutoff||!row.payload||typeof row.payload!=='object'||Array.isArray(row.payload))throw Error('Ineligible quote archive row');
}
function pack(rows,{cutoff}={}){
 const t=time(cutoff);
 if(!Number.isFinite(t)||!Array.isArray(rows)||rows.length<1||rows.length>MAX_ROWS)throw Error('Invalid archive batch');
 const ids=new Set();for(const r of rows){validate(r,t);if(ids.has(r.id))throw Error('Duplicate archive id');ids.add(r.id);}
 const sorted=[...rows].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 const plain=Buffer.from(sorted.map(canonical).join('\n')+'\n','utf8');
 if(plain.length>MAX_BYTES)throw Error('Archive exceeds byte budget');
 const compressed=gzipSync(plain,{level:6});
 const manifest={version:VERSION,format:'canonical-jsonl-gzip',kind:'quote',cutoff,rows:sorted.length,rawBytes:plain.length,compressedBytes:compressed.length,rawSha256:hash(plain),compressedSha256:hash(compressed),idSha256:hash(Buffer.from(canonical(sorted.map(r=>r.id)))),firstId:sorted[0].id,lastId:sorted.at(-1).id,deletionAuthorized:false,...SAFETY};
 return {manifest,compressed};
}
function restore(manifest,compressed){
 if(!manifest||manifest.version!==VERSION||manifest.format!=='canonical-jsonl-gzip'||manifest.kind!=='quote'||manifest.deletionAuthorized!==false||!Buffer.isBuffer(compressed)||compressed.length>MAX_BYTES+65536||compressed.length!==manifest.compressedBytes||hash(compressed)!==manifest.compressedSha256||!Number.isInteger(manifest.rows)||manifest.rows<1||manifest.rows>MAX_ROWS||!Number.isInteger(manifest.rawBytes)||manifest.rawBytes<1||manifest.rawBytes>MAX_BYTES)throw Error('Archive manifest or compressed integrity failure');
 const plain=gunzipSync(compressed,{maxOutputLength:MAX_BYTES});
 if(plain.length!==manifest.rawBytes||hash(plain)!==manifest.rawSha256)throw Error('Archive content integrity failure');
 const lines=plain.toString('utf8').split('\n');if(lines.pop()!=='')throw Error('Invalid archive framing');
 const rows=lines.map(JSON.parse),rebuilt=pack(rows,{cutoff:manifest.cutoff}).manifest;
 for(const key of Object.keys(rebuilt)){if(rebuilt[key]!==manifest[key]&&key!=='compressedBytes'&&key!=='compressedSha256')throw Error('Archive manifest mismatch: '+key);}
 if(!plain.equals(Buffer.from(rows.map(canonical).join('\n')+'\n')))throw Error('Noncanonical archive');
 return rows;
}
module.exports={pack,restore,canonical,VERSION,MAX_ROWS,MAX_BYTES};
