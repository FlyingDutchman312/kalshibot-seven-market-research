'use strict';
function createReader({read,now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),interval=750}){
 let active=false,next=0,blocked=0,strikes=0;const queue=[],pending=new Map(),stats={requests:0,rateLimited:0,deferred:0,coalesced:0};
 function deferred(){return Object.assign(Error('Kalshi shared cooldown active'),{code:'RATE_LIMIT'});}
 async function drain(){if(active)return;active=true;try{while(queue.length){queue.sort((a,b)=>a.priority-b.priority||a.at-b.at);const job=queue.shift();try{if(now()<blocked){stats.deferred++;throw deferred();}await sleep(Math.max(0,next-now()));if(now()<blocked)throw deferred();if(now()-job.at>30000)throw Error('Public read queue expired');next=now()+interval;stats.requests++;const v=await read(job.path,job.opts);strikes=0;job.resolve(v);}catch(e){if(e.status===429){stats.rateLimited++;strikes++;blocked=now()+Math.max(Math.min(120000,10000*2**Math.min(strikes-1,5)),e.retryMs||0);e.code='RATE_LIMIT';}job.reject(e);}finally{pending.delete(job.key);}}}finally{active=false;}}
 function get(path,opts={}){if(!/^\/markets(?:\/[A-Z0-9-]+)?$/.test(path)||opts.headers)return Promise.reject(Error('Only public market reads'));if(now()<blocked){stats.deferred++;return Promise.reject(deferred());}const key=path+JSON.stringify(opts.query||{});if(pending.has(key)){stats.coalesced++;return pending.get(key);}if(queue.length>=40)return Promise.reject(Error('Public queue full'));const promise=new Promise((resolve,reject)=>queue.push({path,opts,key,resolve,reject,priority:path==='/markets'?0:1,at:now()}));pending.set(key,promise);void drain();return promise;}
 return {get,status:()=>({...stats,queued:queue.length,active,cooldownUntil:blocked>now()?new Date(blocked).toISOString():null})};
}
module.exports={createReader};
