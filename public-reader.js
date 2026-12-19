'use strict';
function createReader({read,now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),interval=750}){
  let active=false,next=0,blocked=0,strikes=0;
  const queue=[],pending=new Map(),stats={requests:0,rateLimited:0,deferred:0,coalesced:0};
  function deferred(){return Object.assign(Error('Kalshi shared cooldown active'),{code:'RATE_LIMIT'});}

  async function drain(){
    if(active)return;
    active=true;
    try{
      while(queue.length){
        // Keep the next slot available to live arrivals throughout the spacing wait.
        try{
          while(now()>=blocked && now()<next)await sleep(Math.max(1,next-now()));
        }catch(error){
          for(const job of queue.splice(0)){pending.delete(job.key);job.reject(error);}
          break;
        }
        queue.sort((a,b)=>a.priority-b.priority||a.at-b.at);
        const job=queue.shift();
        try{
          await Promise.resolve();
          const started=now();
          if(started<blocked){stats.deferred++;throw deferred();}
          if(started-job.at>30000)throw Error('Public read queue expired');
          next=started+interval;
          stats.requests++;
          const data=await read(job.path,job.opts);
          strikes=0;
          job.resolve({data,started,finished:now()});
        }catch(e){
          if(e.status===429){
            stats.rateLimited++;
            strikes++;
            blocked=now()+Math.max(Math.min(120000,10000*2**Math.min(strikes-1,5)),e.retryMs||0);
            e.code='RATE_LIMIT';
          }
          job.reject(e);
        }finally{pending.delete(job.key);}
      }
    }finally{active=false;}
  }

  function get(path,opts={}){
    if(!/^\/markets(?:\/[A-Z0-9-]+)?$/.test(path)||opts.headers)return Promise.reject(Error('Only public market reads'));
    const at=now();
    if(at<blocked){stats.deferred++;return Promise.reject(deferred());}
    const key=path+JSON.stringify(opts.query||{});
    const priority=opts.live===true?0:2;
    let job=pending.get(key);
    if(job){
      stats.coalesced++;
      job.priority=Math.min(priority,job.priority);
    }else{
      if(queue.length>=40)return Promise.reject(Error('Public queue full'));
      job={path,opts,key,priority,at};
      job.promise=new Promise((resolve,reject)=>Object.assign(job,{resolve,reject}));
      pending.set(key,job);
      queue.push(job);
      void drain();
    }
    return job.promise.then(({data,started,finished})=>opts.timing?{
      data,timing:{queue_wait_ms:Math.max(0,started-at),http_duration_ms:Math.max(0,finished-started)}
    }:data);
  }
  return {get,status:()=>({...stats,queued:queue.length,active,cooldownUntil:blocked>now()?new Date(blocked).toISOString():null})};
}
module.exports={createReader};
