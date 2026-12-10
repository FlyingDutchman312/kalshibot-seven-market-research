'use strict';
// Integration boundary only. No database credentials, grants, network or startup.
// Backend must implement atomic server-side checks; this adapter cannot grant access.
function createDurableAdapter({backend,enabled=false}={}){
 if(enabled!==true)throw Error('Durable archive adapter disabled');
 const methods=['acquire','release','load','capacity','readPage','commitTransition'];
 if(!backend||!methods.every(k=>typeof backend[k]==='function'))throw Error('Restricted backend required');
 let active=null,busy=false;
 const check=lease=>{if(active!==lease||!lease||lease.expiresAt<=Date.now())throw Error('Inactive archive fence');};
 return {
  async withExclusiveLease(fn){
   if(busy)throw Error('Archive job already running');
   busy=true;
   try{
    const lease=await backend.acquire();
    if(!lease||!Number.isSafeInteger(lease.fence)||lease.fence<1||!Number.isSafeInteger(lease.expiresAt)||lease.expiresAt<=Date.now())throw Error('Exclusive lease unavailable');
    active=Object.freeze({...lease});
    try{return await fn(active);}finally{const held=active;active=null;await backend.release(held);}
   }finally{busy=false;}
  },
  async load(lease){check(lease);return backend.load(lease);},
  async capacity(lease){check(lease);return backend.capacity(lease);},
  async readPage(job,lease){check(lease);return backend.readPage(job,lease);},
  async commitVerifiedTransition(t){
   check(t?.lease);
   if(!/^[a-f0-9]{64}$/.test(t.stateSha)||!['PAGE','ROLLOVER'].includes(t.kind)||!t.next)throw Error('Invalid transition');
   if(t.kind==='PAGE'&&(!/^[a-f0-9]{64}$/.test(t.jobId)||!(/^[a-f0-9]{64}$/).test(t.receipt?.receiptSha256)||t.receipt?.deletionAuthorized!==false))throw Error('Unbound page evidence');
   return (await backend.commitTransition(t))===true;
  }
 };
}
module.exports={createDurableAdapter};
