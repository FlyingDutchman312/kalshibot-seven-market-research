'use strict';
// One attempt per asset per sweep. No historical work while a recent
// settlement is overdue or a recent second read is outstanding.
const RETRY_MS=60000, OVERDUE_MS=1800000;
function select(lanes,attempted,secondReads,now,{fairRecovery=false}={}){
 const eligible=x=>!attempted.has(x.ticker)||now-attempted.get(x.ticker)>=RETRY_MS;
 const pick=(items,oldest)=>items.filter(eligible).sort((a,b)=>Number(!secondReads.has(a.ticker))-Number(!secondReads.has(b.ticker))||(attempted.get(a.ticker)??-1)-(attempted.get(b.ticker)??-1)||(oldest?a.close-b.close:b.close-a.close)||a.ticker.localeCompare(b.ticker))[0];
 const overdue=lanes.missing.some(x=>x.close<now-OVERDUE_MS);
 const recentSecond=lanes.missing.some(x=>secondReads.has(x.ticker));
 const recent=pick(lanes.missing.filter(x=>x.close<now-OVERDUE_MS),true)||pick(lanes.missing,false);
 if(recent)return {item:recent,lane:'recent',historicalPaused:overdue,...(fairRecovery?{reason:'recent_eligible'}:{})};
 if(lanes.missing.length&&(!fairRecovery||overdue||recentSecond))return {item:null,lane:null,historicalPaused:true,...(fairRecovery?{reason:overdue?'recent_overdue':recentSecond?'recent_second_read_wait':'recent_pending'}:{})};
 const historical=pick(lanes.legacy,true);
 return {item:historical||null,lane:historical?'historical':null,historicalPaused:false,...(fairRecovery?{reason:historical?(lanes.missing.length?'recent_retry_wait':'historical_eligible'):'no_eligible_work'}:{})};
}
function note(secondReads,ticker,result){
 if(result==='awaiting_second_read')secondReads.add(ticker);
 else if(['verified','legacy_reconciled','conflict','legacy_reconciliation_disabled'].includes(result))secondReads.delete(ticker);
}
module.exports={select,note,RETRY_MS,OVERDUE_MS};
