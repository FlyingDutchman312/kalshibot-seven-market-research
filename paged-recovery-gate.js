'use strict';
// Separate historical scan gate: a truncated lifetime inventory is not itself a recent outage.
// Never bypass missing, conflicting, invalid, stale or unverified recent inventory.
function allowPaged({enabled,restored,reader,working,lastPoll,now,pollMs,assets,freshness,inventories,blocked,secondReads}){
 return enabled===true&&restored===true&&!blocked&&!working&&Number.isFinite(Date.parse(lastPoll))&&now-Date.parse(lastPoll)>=0&&now-Date.parse(lastPoll)<=pollMs*2&&reader.queued===0&&!reader.active&&!reader.cooldownUntil&&inventories.size===assets.length&&assets.every(s=>{
 const f=freshness[s],v=inventories.get(s);
 return !!f&&!!v&&Number.isFinite(Date.parse(f.at))&&now-Date.parse(f.at)>=0&&now-Date.parse(f.at)<=pollMs*2&&f.overdue===0&&f.conflicts===0&&f.invalid===0&&f.pending===0&&v.missing.length===0&&!v.missing.some(x=>secondReads.has(x.ticker));
 });
}
module.exports={allowPaged};
