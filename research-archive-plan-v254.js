'use strict';
// Offline planning only. No credentials, network, deletion, or activation.
const {ASSETS,SAFETY}=require('./research-grid-v253');
const {MAX_ROWS}=require('./research-archive-v253');
const DAY=86400000;
function planNext({state,capacity,now=Date.now(),limit=100}={}){
 const blocked=reason=>({ready:false,reason,deletionAuthorized:false,...SAFETY});
 if(!Number.isSafeInteger(now)||!Number.isInteger(limit)||limit<1||limit>MAX_ROWS)return blocked('INVALID_CONFIG');
 if(!capacity||capacity.verified!==true||!Number.isSafeInteger(capacity.usedBytes)||!Number.isSafeInteger(capacity.limitBytes)||!Number.isSafeInteger(capacity.reservedBytes)||capacity.usedBytes<0||capacity.reservedBytes<0||capacity.limitBytes<=0)return blocked('UNKNOWN_CAPACITY');
 if(capacity.usedBytes+capacity.reservedBytes>=capacity.limitBytes)return blocked('CAPACITY_EXHAUSTED');
 if(!state||!Number.isInteger(state.nextAsset)||state.nextAsset<0||state.nextAsset>=ASSETS.length||!Number.isSafeInteger(state.cutoffMs)||state.cutoffMs%DAY!==0||state.cutoffMs>now-7*DAY||!state.cursors||typeof state.cursors!=='object')return blocked('INVALID_PROGRESS');
 const symbol=ASSETS[state.nextAsset],cursor=state.cursors[symbol];
 if(typeof cursor!=='string'||(cursor&&!/^quote:KX[A-Z0-9-]+:[0-9]+$/.test(cursor)))return blocked('INVALID_CURSOR');
 return {ready:true,symbol,afterId:cursor,cutoff:new Date(state.cutoffMs).toISOString(),limit,remainingBytes:capacity.limitBytes-capacity.usedBytes-capacity.reservedBytes,deletionAuthorized:false,...SAFETY};
}
function initialState(now=Date.now()){
 if(!Number.isSafeInteger(now)||now<7*DAY)throw Error('Invalid clock');
 return {version:1,nextAsset:0,cutoffMs:Math.floor((now-7*DAY)/DAY)*DAY,cursors:Object.fromEntries(ASSETS.map(x=>[x,'']))};
}
module.exports={planNext,initialState};
