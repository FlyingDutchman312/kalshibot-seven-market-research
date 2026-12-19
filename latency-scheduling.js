'use strict';
const {checkpoint}=require('./lib');

function rotatingAssets(assets,cycle){
  if(!assets.length)return [];
  const offset=cycle%assets.length;
  return assets.slice(offset).concat(assets.slice(0,offset));
}

// Cached times affect ordering only. Eligibility uses the new observation.
function pollOrder(assets,cycle,cache,now=Date.now()){
  function deadline(symbol){
    const market=cache.get(symbol)?.market;
    if(!market || Date.parse(market.close_time)<=now)return Infinity;
    const minute=checkpoint(market,now);
    return minute===null ? Infinity : Math.min(Date.parse(market.close_time),
      Date.parse(market.open_time)+minute*60000+54000);
  }
  // Stable sort keeps the rotation for simultaneous windows and ordinary polls.
  return rotatingAssets(assets,cycle).sort((a,b)=>deadline(a)-deadline(b));
}
function observedCheckpoint(market,received,now=Date.now()){
  const minute=checkpoint(market,received);
  return minute && minute===checkpoint(market,now) && now<Date.parse(market.close_time) ? minute : null;
}
module.exports={rotatingAssets,pollOrder,observedCheckpoint};
