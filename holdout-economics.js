'use strict';
// Conditional research scenarios: one contract, settlement payout, no execution.
const SHIFTS=[0,1,2,3], RATE=.07;
const valid=p=>typeof p==='number'&&Number.isFinite(p)&&p>0&&p<1;
const prob=p=>typeof p==='number'&&Number.isFinite(p)&&p>=0&&p<=1;
const round=x=>Math.round(x*1e8)/1e8;
function cost(ask,cents){
 const price=round(ask+cents/100);
 if(!valid(price))return null;
 const fee=Math.ceil(RATE*price*(1-price)*100-1e-10)/100;
 return {price,fee,total:round(price+fee)};
}
function compare(rows,models){
 const common=rows.filter(r=>r.sh?.quality==='PASS'&&valid(r.sh.yes_ask)&&valid(r.sh.no_ask)&&[0,1].includes(r.y)&&Object.values(models).every(fn=>prob(fn(r))));
 const summaries=Object.entries(models).map(([model,fn])=>{
  const selected=[];
  for(const r of common){
   const p=fn(r),yes=p>=.5,confidence=yes?p:1-p,ask=yes?r.sh.yes_ask:r.sh.no_ask,base=cost(ask,0);
   if(confidence-base.total>1e-10)selected.push({ask,confidence,win:Number(yes===Boolean(r.y))});
  }
  return {model,eligible:selected.length,skipped:common.length-selected.length,stress:SHIFTS.map(cents=>{
   const priced=selected.map(r=>({...r,c:cost(r.ask,cents)})).filter(r=>r.c!==null);
   const unavailable=selected.length-priced.length;
   const sum=fn=>round(priced.reduce((s,r)=>s+fn(r),0));
   const commitment=sum(r=>r.c.total),net=sum(r=>r.win-r.c.total);
   return {slippage_cents:cents,selected_n:selected.length,priced_n:priced.length,unavailable_n:unavailable,wins:sum(r=>r.win),estimated_fees_usd:sum(r=>r.c.fee),commitment_usd:commitment,priced_subset_net_usd:priced.length?net:null,full_cohort_net_usd:priced.length&&!unavailable?net:null,mean_net_per_contract:priced.length&&!unavailable?round(net/priced.length):null,return_on_cost:commitment>0&&!unavailable?round(net/commitment):null,positive_estimated_edge_n:priced.filter(r=>r.confidence-r.c.total>1e-10).length};
  })};
 });
 return {research_only:true,orders_enabled:false,promotion_enabled:false,actual_fills:false,holdout_n:rows.length,common_quote_n:common.length,excluded_quote_n:rows.length-common.length,policy:{contracts:1,assumed_taker_rate:RATE,fee_rounding:'up to whole cent per contract (conservative assumption)',selection:'Predicted side and positive estimated net edge at unshifted ask; same selected cohort stressed at all shifts, no hindsight reselection.',note:'Different models may select different markets from the common quote cohort. No liquidity or exchange quote timestamp verification. Fee schedule and fills are assumptions, not verified. Not a portfolio simulation.'},models:summaries};
}
module.exports={compare,cost};
