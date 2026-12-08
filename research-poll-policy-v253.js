'use strict';
// Research-only scheduling policy. Never accelerates without explicit opt-in.
function createPolicy({enabled=false,baseMs=30000,now=Date.now}={}){
 if(!Number.isInteger(baseMs)||baseMs<15000||baseMs>300000)throw Error('Invalid baseline polling interval');
 let previous=null,stable=0,holdUntil=0,reason='BASELINE',interval=baseMs;
 function decide({reader,storage,settlementBusy=false,pendingSecondReads=0,pollDurationMs,healthy=false,lateWindow=false}={}){
  const t=now();
  if(!enabled){reason='DISABLED';interval=baseMs;return interval;}
  const valid=reader&&Number.isFinite(reader.rateLimited)&&Number.isFinite(reader.requests)&&Number.isFinite(reader.queued)&&storage&&Number.isFinite(storage.failures)&&Number.isFinite(storage.timeouts)&&Number.isFinite(pollDurationMs);
  const increased=previous&&valid&&(reader.rateLimited!==previous.rateLimited||storage.failures!==previous.failures||storage.timeouts!==previous.timeouts);
  if(valid)previous={rateLimited:reader.rateLimited,failures:storage.failures,timeouts:storage.timeouts};
  if(!valid||!healthy||increased||reader.cooldownUntil||reader.queued>0||reader.active||settlementBusy||pendingSecondReads>0||pollDurationMs>10000){
   stable=0;holdUntil=Math.max(holdUntil,t+120000);reason='PROTECT_BASELINE';interval=baseMs;return interval;
  }
  stable++;
  if(t<holdUntil||stable<5||!lateWindow){reason='BASELINE_WARMUP_OR_EARLY';interval=baseMs;return interval;}
  reason='LATE_WINDOW_BOUNDED';interval=Math.min(baseMs,15000);return interval;
 }
 return {decide,status:()=>({enabled,interval,reason,stable,holdUntil:holdUntil>now()?new Date(holdUntil).toISOString():null})};
}
module.exports={createPolicy};
