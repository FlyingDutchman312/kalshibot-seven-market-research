'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..','public');
test('calibration dashboard has unique required element IDs and versioned script',()=>{
 const html=fs.readFileSync(path.join(root,'independent-scorecards.html'),'utf8'),js=fs.readFileSync(path.join(root,'independent-scorecards.js'),'utf8');
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(new Set(ids).size,ids.length);
 for(const id of ['calStatus','calTrain','calHoldout','calWeight','calAdvantage','calDetails','calModels','calBins','calEconNote','calEconomics','calReadNote','adaptiveStatus','adaptiveRows','adaptiveNote']){assert.ok(ids.includes(id),id);assert.ok(js.includes("'"+id+"'"),id);}
 assert.ok(html.includes('/independent-scorecards.js?v=2.5.2'));
 assert.ok(js.includes('renderCalibration();'));
 assert.ok(js.includes('renderAdaptive();'));
});
test('dashboard link preserves existing authenticated research route',()=>{
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8'),js=fs.readFileSync(path.join(root,'independent-scorecards.js'),'utf8');
 assert.ok(html.includes('/independent-scorecards.html'));
 assert.ok(js.includes('/api/independent-scorecards?symbol='));
 assert.ok(js.includes('x-viewer-passphrase'));
 assert.ok(!js.includes('innerHTML'));
});

 test('rolling calibration dashboard has unique required IDs',()=>{const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'../public/independent-scorecards.html'),'utf8');for(const id of ['rollingStatus','rollingModels','rollingEconomics'])assert.equal(html.split('id="'+id+'"').length-1,1);});
