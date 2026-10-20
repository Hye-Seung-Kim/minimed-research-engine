import fs from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {createStore} from '../server/minimed/store.js';
import {readEffectiveSnapshot as readSnapshot} from '../server/minimed/effective-snapshot.js';
import {extractRevenueFacts,firstReleaseHistory} from '../shared/minimed/history.js';
import {scoreForecast,issuedForecastPerformance} from '../shared/minimed/forecast.js';
import {backtest,historicalSnapshot,scorePrediction,summarizeScores} from '../shared/minimed/backtest.js';
import {MODEL_VERSION,makeBaseline} from '../shared/minimed/model.js';
import {FORECAST_POLICY_VERSION,forecastPolicy} from '../shared/minimed/policy.js';
import {INTERVAL_EVALUATION} from '../shared/minimed/interval-policy.js';
import {companyIdentityMatches} from '../shared/minimed/companies.js';
const now=new Date().toISOString();
const args=process.argv.slice(2);
const value=(flag)=>{const i=args.indexOf(flag);if(i<0)return null;if(!args[i+1]||args[i+1].startsWith('--'))throw new Error(flag+' requires a value');return args[i+1]};
const supplied=value('--facts');
let raw;
if(supplied)raw=await fs.readFile(resolve(supplied),'utf8');
else{
 const response=await fetch('https://data.sec.gov/api/xbrl/companyfacts/CIK0002062583.json',{headers:{'User-Agent':process.env.SEC_USER_AGENT||'MiniMedResearchPrototype/0.2'},signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw new Error('SEC HTTP '+response.status);
 raw=await response.text();
}
if(raw.length>12000000)throw new Error('SEC response exceeds 12 MB');
const facts=JSON.parse(raw);
const output=resolve(value('--output')||'output/verification/'+now.replaceAll(':','-'));
if(!companyIdentityMatches('minimed',facts))throw Error('SEC identity mismatch');
const original=await readSnapshot();const snapshot={...original,retrievedAt:now,revenueFacts:extractRevenueFacts(facts,now.slice(0,10))};
const store=await createStore();let forecasts;try{forecasts=await store.list('forecasts');}finally{await store.close()}
const actuals=firstReleaseHistory(snapshot);const rows=forecasts.flatMap(f=>scoreForecast(f,snapshot).map(r=>({forecastId:f.id,modelVersion:f.modelVersion,policyVersion:f.policy?.version,issuedAt:f.createdAt,dataVersion:f.dataVersion,period:r.period,horizon:r.quarter,p05:r.revenue.p05,p50:r.revenue.p50,p95:r.revenue.p95,scoreStatus:r.scoreStatus,actual:r.actual,knownActual:r.knownActual,actualAvailableAt:r.actualAvailableAt,actualSource:r.actualSource,error:r.error,covered90:r.covered90})));
const groups=[...new Set(rows.map(r=>r.modelVersion+'|'+r.policyVersion))].map(key=>{
 const [model,policy]=key.split('|');const subset=rows.filter(r=>r.modelVersion===model&&r.policyVersion===policy);
 const scored=subset.filter(r=>r.scoreStatus==='scored');return {modelVersion:model,policyVersion:policy,issuedForecasts:new Set(subset.map(r=>r.forecastId)).size,scoredTargets:new Set(scored.map(r=>r.period)).size,byHorizon:Array.from({length:8},(_,i)=>{const eligible=scored.filter(r=>r.horizon===i+1);const distinct=new Map();for(const r of eligible)if(!distinct.has(r.period)||r.issuedAt>distinct.get(r.period).issuedAt)distinct.set(r.period,r);const cases=[...distinct.values()].map(r=>({cutoff:r.issuedAt,prediction:{p50:r.p50,p05:r.p05,p95:r.p95},actual:r.actual,...scorePrediction({p50:r.p50,p05:r.p05,p95:r.p95},r.actual)}));return{horizon:i+1,...summarizeScores(cases)}})}
});
const retrospective=backtest(snapshot);const structural=retrospective.cases.filter(r=>r.method==='reference');
const report={schemaVersion:1,checkedAt:now,modelVersion:MODEL_VERSION,policyVersion:FORECAST_POLICY_VERSION,source:{inputMode:supplied?'supplied-file':'live-sec-fetch',url:'https://data.sec.gov/api/xbrl/companyfacts/CIK0002062583.json',sha256:createHash('sha256').update(raw).digest('hex'),cik:facts.cik,entityName:facts.entityName},snapshotVersion:original.version,latestFirstRelease:actuals.at(-1),definitions:{intervalEvaluation:INTERVAL_EVALUATION,hit:'First-release actual within the saved p05–p95 revenue interval; not exact point equality.',error:'Predicted median minus first-release reported revenue, USD millions.',sample:'Distinct realized target quarters at each model/policy/horizon. Forecast revisions are not independent observations.',dateRule:'Only actuals first published on a later UTC date than issuance are scored; same-day publications are conservatively excluded because source timestamps are date-only.'},prospective:{status:rows.some(r=>r.scoreStatus==='scored')?'observed-results':'awaiting-actuals',issuedRecords:forecasts.length,distinctTargetPeriods:new Set(rows.map(r=>r.period)).size,scoredTargetPeriods:new Set(rows.filter(r=>r.scoreStatus==='scored').map(r=>r.period)).size,current:issuedForecastPerformance(forecasts,snapshot),byVersion:groups,rows},retrospective:{classification:'development-backtest-not-prospective',modelVersion:MODEL_VERSION,paired:retrospective.paired,byHorizon:retrospective.byHorizon,cases:structural.map(r=>({cutoff:r.cutoff,target:r.period,horizon:r.horizon,prediction:r.prediction,actual:r.actual,absoluteError:r.absoluteError,percentageError:r.percentageError,covered90:r.covered90,actualAvailableAt:r.actualAvailableAt}))},frozenForecastManifest:forecasts.map(f=>({id:f.id,modelVersion:f.modelVersion,policyVersion:f.policy?.version,issuedAt:f.createdAt,dataVersion:f.dataVersion,sha256:createHash('sha256').update(JSON.stringify(f)).digest('hex')}))};
await fs.mkdir(output,{recursive:true});await fs.writeFile(output+'/sec-companyfacts.json',raw);await fs.writeFile(output+'/report.json',JSON.stringify(report,null,2));await fs.writeFile(output+'/frozen-forecasts.json',JSON.stringify(forecasts,null,2));
const columns=['forecastId','modelVersion','policyVersion','issuedAt','period','horizon','p05','p50','p95','scoreStatus','actual','actualAvailableAt','error','covered90'];const cell=v=>v==null?'':JSON.stringify(String(v));await fs.writeFile(output+'/forecast-ledger.csv',[columns.join(','),...rows.map(r=>columns.map(k=>cell(r[k])).join(','))].join('\n'));

const latestCurrent=forecasts.filter(f=>f.modelVersion===MODEL_VERSION&&f.policy?.version===FORECAST_POLICY_VERSION).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0];
const first=latestCurrent?.quarterly[0];
const old=structural.find(r=>r.horizon===1);
const pretty=v=>v==null?'Not measurable':Number(v).toFixed(2);
// Retain every historical interval outcome, and explain which uncertainty it modeled.
const oldOrigin=old&&actuals.find(r=>r.period===old.trainThrough&&r.availableAt===old.cutoff);const oldHistorical=oldOrigin&&historicalSnapshot(snapshot,oldOrigin);const oldShock=oldHistorical?makeBaseline(oldHistorical,forecastPolicy(oldHistorical).input).volatility:null;
const md=[
 '# Issued forecast verification',
 '',
 `Checked ${now}. Model ${MODEL_VERSION}, policy ${FORECAST_POLICY_VERSION}.`,
 '',
 '## Result',
 '',
 `Saved forecast versions: ${forecasts.length}. Distinct target quarters across them: ${report.prospective.distinctTargetPeriods}. Realized target quarters eligible for prospective scoring: ${report.prospective.scoredTargetPeriods}.`,
 '',
 report.prospective.scoredTargetPeriods?'See the per-version and per-horizon results in report.json.':'Actual forecast hit rate, MAE, MAPE and interval coverage are not measurable yet. Zero eligible observations is not a 0% hit rate.',
 '',
 `The latest first-release actual in the checked source data is ${actuals.at(-1)?.period}: $${actuals.at(-1)?.revenue}m, published ${actuals.at(-1)?.availableAt}.`,
 '',
 '## Frozen next target',
 '',
 latestCurrent?`Forecast ${latestCurrent.id}, issued ${latestCurrent.createdAt}, targets ${first.period}. Median $${pretty(first.revenue.p50)}m; modeled 90% range $${pretty(first.revenue.p05)}m–$${pretty(first.revenue.p95)}m. Actual: awaiting publication.`:'No forecast from the current model is stored.',
 '',
 '## Historical development diagnostic',
 '',
 INTERVAL_EVALUATION.historical,
 '',
 old?`${old.cutoff} → ${old.period}: prediction $${pretty(old.prediction.p50)}m, actual $${pretty(old.actual)}m, absolute error $${pretty(old.absoluteError)}m (${pretty(old.percentageError)}%). Actual inside the 90% interval: ${old.covered90?'yes':'no'}. Matched last-quarter benchmark absolute error: $${pretty(retrospective.paired.benchmarkMae)}m.${oldShock&&oldShock.status!=='estimated'?` At that cutoff the revenue-shock layer was ${oldShock.status}, so this remains one failed historical parameter-only range, not a test of the current revenue-shock calibration.`:''} Per-case causes: node scripts/diagnose-backtest.mjs.`:'No eligible structural historical case.',
 '',
 'This is a retrospective development test, not a forecast actually issued before that result. It does not establish the new volatility layer’s coverage. Models and policy versions are reported separately; repeated forecast revisions do not create additional independent actual quarters.',
 '',
 '## Evidence and reproduction',
 '',
 `SEC Company Facts SHA-256: ${report.source.sha256}. Input mode: ${report.source.inputMode}.`,
 '',
 '[SEC Company Facts](https://data.sec.gov/api/xbrl/companyfacts/CIK0002062583.json), [MiniMed FY27 quarterly results](https://investors.minimed.com/2027), [Q1 FY27 release](https://investors.minimed.com/2026-09-01-MiniMed-Delivers-Strong-Start-to-Fiscal-Year-2027-with-U-S-Growth-Acceleration).',
 '',
 'The JSON report retains scored/pending decisions, per-version metrics and hashes of frozen forecasts. The CSV is a forecast ledger. Hashes detect changes relative to this local archive; they are not independent timestamp certification. The script reads stored predictions and does not refit them, replace them, or write scoring results back to the live database.',
 '',
 'From the project root: node --env-file-if-exists=.env scripts/verify-issued.mjs',
 '',
 'For offline reproduction: node scripts/verify-issued.mjs --facts /path/to/sec-companyfacts.json --output /path/to/report-directory',
 '',
 'The publication rule conservatively excludes same-UTC-date actuals because source dates have no publication times. Local model versions can change after export; retain the source revision when reproducing old retrospective diagnostics.',
 ''
].join('\n');
await fs.writeFile(output+'/verification.md',md);
console.log(JSON.stringify({output,checkedAt:now,modelVersion:MODEL_VERSION,issuedForecasts:forecasts.length,realizedTargetQuarters:report.prospective.scoredTargetPeriods,status:report.prospective.status,historicalCases:structural.length},null,2));
