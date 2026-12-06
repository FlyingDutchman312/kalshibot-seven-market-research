'use strict';
// Permanent append-only research registry. Never creates orders or modifies historical rows.
const {createHash}=require('node:crypto');
const {gzipSync,gunzipSync}=require('node:zlib');
const {canonical}=require('./research-archive-v253');
const {positiveIds,TOTAL}=require('./research-candidate-ledger-v253');
const {ASSETS,MODELS,SLIPPAGE,CHECKPOINT_SECONDS,SAFETY}=require('./research-grid-v253');
const {PINS,CUTOFF}=require('./research-pinned-discovery-v253');
const hash=b=>createHash('sha256').update(b).digest('hex');
const enc=x=>Buffer.from(canonical(x));
const BUCKET='mission-control-research-archive',MAX=10*1024*1024,MAX_RAW=32*1024*1024;
function packRegistry(symbol,reportBytes,ledgerBytes){
 if(!ASSETS.includes(symbol)||!Buffer.isBuffer(reportBytes)||!Buffer.isBuffer(ledgerBytes)||reportBytes.length>MAX||ledgerBytes.length>MAX_RAW)throw Error('Invalid registry input');
 const r=JSON.parse(reportBytes.toString()),b=r.report;
 if(!reportBytes.equals(enc(r))||!b||b.symbol!==symbol||b.cutoff!==CUTOFF||b.datasetSha256!==PINS[symbol][1]||r.archivePrefix!=='datasets/v1/'+symbol+'/'+PINS[symbol][0]||r.sourceCommit!=='0bed0b81ef963ca0ea8ab0a3c8bfed93c60235f4'||r.durablePersisted!==false||r.sha256!==hash(enc(b))||r.ledgerSha256!==hash(ledgerBytes)||r.ledgerBytes!==ledgerBytes.length||b.qualified!==false||b.status!=='DISCOVERY_ONLY'||Object.entries(SAFETY).some(([k,v])=>r[k]!==v||b[k]!==v))throw Error('Registry report integrity failure');
 const text=ledgerBytes.toString('utf8');if(!text.endsWith('\n'))throw Error('Incomplete ledger');
 const groups=new Map(),seen=new Set(),counts={positive:0,negative:0,flat:0,empty:0,positive100:0},checkpoints=new Set(b.checkpoints.map(c=>c.seconds));let examined=0,pages=0;
 if(checkpoints.size!==b.checkpoints.length||[...checkpoints].some(s=>!CHECKPOINT_SECONDS.includes(s)))throw Error('Invalid registry checkpoints');
 for(const line of text.slice(0,-1).split('\n')){
  const p=JSON.parse(line),x=p.body,c=x.context;
  if(line!==canonical(p)||seen.has(p.id)||c.symbol!==symbol||c.datasetSha256!==b.datasetSha256||c.modelSha256!==b.modelSha256||c.codeSha256!==b.codeSha256||c.cutoff!==b.cutoff||c.discoveryStart!==b.discoveryStart||!checkpoints.has(c.seconds)||!MODELS.includes(c.model)||!SLIPPAGE.includes(c.slippage))throw Error('Registry page lineage mismatch');
  const ids=positiveIds(p);if(ids.length!==x.positive)throw Error('Registry positive bitmap mismatch');
  seen.add(p.id);const key=[c.seconds,c.model,c.slippage].join(':');const offset=groups.get(key)??0;if(x.offset!==offset)throw Error('Registry page gap');groups.set(key,offset+x.count);
  for(const k of Object.keys(counts)){if(!Number.isSafeInteger(x[k])||x[k]<0||x[k]>x.count)throw Error('Invalid registry count');counts[k]+=x[k];}
  if(x.positive+x.negative+x.flat+x.empty!==x.count||x.positive100>x.positive)throw Error('Invalid registry page totals');
  examined+=x.count;pages++;
 }
 if(groups.size!==checkpoints.size*MODELS.length*SLIPPAGE.length||[...groups.values()].some(n=>n!==TOTAL)||pages!==b.pages||examined!==b.examined||Object.keys(counts).some(k=>counts[k]!==b[k]))throw Error('Registry coverage mismatch');
 const raw=enc({report:r,ledger:ledgerBytes.toString('utf8')}),compressed=gzipSync(raw,{level:6});if(raw.length>MAX_RAW||compressed.length>MAX)throw Error('Registry budget exceeded');
 const manifest={version:'mc-candidate-registry-v1',symbol,cutoff:CUTOFF,datasetSha256:b.datasetSha256,reportSha256:r.sha256,ledgerSha256:r.ledgerSha256,sourceCommit:r.sourceCommit,discoveryCodeSha256:r.discoveryCodeSha256,examined,positive:counts.positive,positive100:counts.positive100,pages,rawBytes:raw.length,compressedBytes:compressed.length,rawSha256:hash(raw),compressedSha256:hash(compressed),deletionAuthorized:false,...SAFETY};
 return {manifest,compressed,prefix:'registries/v1/'+symbol+'/'+hash(enc(manifest))};
}
function restoreRegistry(manifest,compressed,prefix){
 if(!manifest||!ASSETS.includes(manifest.symbol)||!Buffer.isBuffer(compressed)||compressed.length>MAX||compressed.length!==manifest.compressedBytes||hash(compressed)!==manifest.compressedSha256||prefix!=='registries/v1/'+manifest.symbol+'/'+hash(enc(manifest)))throw Error('Registry archive integrity failure');
 const raw=gunzipSync(compressed,{maxOutputLength:MAX_RAW});if(raw.length!==manifest.rawBytes||hash(raw)!==manifest.rawSha256)throw Error('Registry raw integrity failure');
 const decoded=JSON.parse(raw.toString());if(!raw.equals(enc(decoded)))throw Error('Noncanonical registry');
 const restored=packRegistry(manifest.symbol,enc(decoded.report),Buffer.from(decoded.ledger));
 if(canonical({...restored.manifest,compressedBytes:manifest.compressedBytes,compressedSha256:manifest.compressedSha256})!==canonical(manifest))throw Error('Registry restore mismatch');
 return decoded;
}
module.exports={packRegistry,restoreRegistry,BUCKET,MAX};
