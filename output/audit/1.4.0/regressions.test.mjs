import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildForecast, fiscalYearSpecs, forecastSignatureData } from '/Users/hyeseung/work/minimed-growth-engine/shared/minimed/forecast.js';
import { createForecastService } from '/Users/hyeseung/work/minimed-growth-engine/server/minimed/forecast-service.js';
import { compareBenchmark } from '/Users/hyeseung/work/minimed-growth-engine/shared/minimed/comparisons.js';
const root='/Users/hyeseung/work/minimed-growth-engine';
const snapshot=JSON.parse(readFileSync(root+'/.minimed/snapshot.json'));
const guidance=JSON.parse(readFileSync(root+'/data/minimed/guidance.json'))[0];
const baseForecast={...buildForecast(snapshot),id:'independent-audit',createdAt:snapshot.retrievedAt};
function nextSnapshot(){
 const next=structuredClone(snapshot);next.version='synthetic-next-release';next.retrievedAt='2026-12-01T00:00:00Z';
 next.revenueFacts.push({start:'2026-08-01',end:'2026-10-30',revenue:1000,availableAt:'2026-12-01',accession:'0002062583-26-999999',tag:'RevenueFromContractWithCustomerExcludingAssessedTax',form:'10-Q',url:'https://example.com/synthetic-sec-fixture'});
 return next;
}
function memory(){const db=new Map();return {async get(b,k){return db.get(b+':'+k)||null},async put(b,k,v){db.set(b+':'+k,structuredClone(v))},async list(b){return [...db].filter(([k])=>k.startsWith(b+':')).map(([,v])=>v)}}}
test('control: current annual distribution and five-group attribution reconcile',()=>{
 const c=compareBenchmark(guidance,snapshot,baseForecast,{today:'2026-10-20'});const e=c.explanation;
 assert.ok(Math.abs(e.anchor+e.contributions.reduce((n,c)=>n+c.value,0)+e.monteCarlo-c.modelValue)<1e-8);
 assert.equal(c.modelValue,baseForecast.periodSums[0].revenue.p50);assert.equal(c.judgment,'inside-range');
});
test('new actual must replace that quarter in the annual simulated sum',()=>{
 const spec=fiscalYearSpecs(nextSnapshot(),8).find(s=>s.period==='FY27');
 assert.equal(spec.offset,1843,'Q1 843 + newly released Q2 1000 must be fixed actuals');
 assert.deepEqual(spec.quarters,[2,3],'only Q3 and Q4 should remain simulated');
});
test('comparison distribution actual offset must match the displayed actual components',()=>{
 const next=nextSnapshot(),f={...buildForecast(next),id:'later-release',createdAt:next.retrievedAt};
 const c=compareBenchmark(guidance,next,f,{today:'2026-12-01'});
 const shownActuals=c.components.filter(p=>p.type==='actual').reduce((n,p)=>n+p.value,0);
 assert.equal(f.periodSums.find(s=>s.period==='FY27').offset,shownActuals,'annual fan and table must use the same actual quarters');
});
test('a partial cached forecast with the current model string must not be accepted as complete',async()=>{
 const store=memory(),signature=createHash('sha256').update(JSON.stringify(forecastSignatureData(snapshot))).digest('hex');
 const partial=structuredClone(baseForecast);delete partial.periodSums;await store.put('forecasts',signature,partial);
 let calls=0;const service=createForecastService({store,getSnapshot:()=>snapshot,run:async()=>{calls++;return baseForecast},refreshData:async()=>{}});
 await service.start();const f=await service.ensureForecast();service.stop();
 assert.equal(calls,1,'stored output shape should be checked, version string alone is insufficient');
 assert.ok(f.periodSums?.length);
});
