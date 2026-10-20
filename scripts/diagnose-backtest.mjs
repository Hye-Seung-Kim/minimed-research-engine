import fs from 'node:fs/promises';
import {resolve} from 'node:path';
import {readEffectiveSnapshot as readSnapshot} from '../server/minimed/effective-snapshot.js';
import {firstReleaseHistory,quarterlyHistory,forecastPeriod} from '../shared/minimed/history.js';
import {historicalSnapshot} from '../shared/minimed/backtest.js';
import {forecastPolicy} from '../shared/minimed/policy.js';
import {MODEL_VERSION,makeBaseline,simulate} from '../shared/minimed/model.js';
// Explains each one-quarter-ahead structural backtest case: what the model could see at the
// cutoff, which adjustments it applied, and how the miss splits. The hindsight line uses
// today's seasonal estimate and is a diagnosis, never a corrected forecast.
const args=process.argv.slice(2);const i=args.indexOf('--output');const output=i<0?null:resolve(args[i+1]);
const s=await readSnapshot();const first=firstReleaseHistory(s);const today=makeBaseline(s,forecastPolicy(s).input,{revenueNoise:false});
const fmt=(v,d=1)=>Number(v).toFixed(d);const money=(v)=>(v<0?'−':'+')+'$'+fmt(Math.abs(v))+'m';const pct=(v)=>fmt(v*100,1)+'%';
const cases=[];
for(const origin of first){
 const target=first.find(r=>r.period===forecastPeriod(origin.period,1)&&r.availableAt>origin.availableAt);
 if(!target||quarterlyHistory(s,origin.availableAt).at(-1)?.end!==origin.end)continue;
 const h=historicalSnapshot(s,origin);if(!h)continue;
 const input=forecastPolicy(h).input;const b=makeBaseline(h,input);
 const q=simulate(h,input,{internal:true}).quarterly[0].revenue;
 const calendar=b.extraWeekUplift[0],seasonal=b.seasonalUplift[0];
 const underlying=q.p50/(1+calendar)/(1+seasonal);
 const e=today.seasonality.effects;const hindsightSeason=today.seasonality.status==='unavailable'?null:Math.exp(e[target.period[1]]-e[origin.period[1]])-1;
 const actualDisclosed=target.extraWeekLow!==undefined?(target.extraWeekLow+target.extraWeekHigh)/2:null;
 cases.push({cutoff:origin.availableAt,origin:origin.period,target:target.period,baseline:origin.revenue,actual:target.revenue,
  prediction:{p05:q.p05,p50:q.p50,p95:q.p95},error:q.p50-target.revenue,naiveError:origin.revenue-target.revenue,
  atCutoff:{publicQuarters:quarterlyHistory(s,origin.availableAt).map(r=>r.period),seasonality:b.seasonality.status,seasonalityReason:b.seasonality.reason||null,shockLayer:b.volatility.status,shockLayerReason:b.volatility.reason||null},
  applied:{extraWeekUplift:calendar,seasonalUplift:seasonal,underlying13WeekChange:underlying/origin.revenue-1},
  actualImplied:{disclosedExtraWeek:actualDisclosed,underlying13WeekChange:actualDisclosed==null?null:target.revenue/(1+actualDisclosed)/origin.revenue-1},
  hindsight:{seasonalFactor:hindsightSeason,prediction:hindsightSeason==null?null:q.p50/(1+seasonal)*(1+hindsightSeason)}});
}
const lines=['# One-quarter-ahead backtest diagnosis','',`Model ${MODEL_VERSION}. Generated ${new Date().toISOString()}. The hindsight figures use seasonal factors estimated from data published after the cutoff; they explain the miss and are not a forecast.`,''];
for(const c of cases){
 const h=c.hindsight.prediction;
 lines.push(`## ${c.origin} → ${c.target} (cutoff ${c.cutoff})`,'',
 `Prediction $${fmt(c.prediction.p50)}m (90% $${fmt(c.prediction.p05)}m–$${fmt(c.prediction.p95)}m); actual $${fmt(c.actual)}m; error ${money(c.error)}. Last-quarter benchmark error ${money(c.naiveError)}.`,'',
 `Public quarters at cutoff: ${c.atCutoff.publicQuarters.join(', ')}. Seasonality: ${c.atCutoff.seasonality}${c.atCutoff.seasonalityReason?` (${c.atCutoff.seasonalityReason})`:''}. Revenue-shock layer: ${c.atCutoff.shockLayer}${c.atCutoff.shockLayerReason?` (${c.atCutoff.shockLayerReason})`:''}.`,'',
 `Applied: extra-week uplift ${pct(c.applied.extraWeekUplift)}, seasonal uplift ${pct(c.applied.seasonalUplift)}, underlying 13-week change ${pct(c.applied.underlying13WeekChange)}.`+(c.actualImplied.underlying13WeekChange==null?'':` Actual underlying 13-week change after the disclosed ${pct(c.actualImplied.disclosedExtraWeek)} extra week: ${pct(c.actualImplied.underlying13WeekChange)}.`),'',
 h==null?'No seasonal estimate is available even with hindsight.':`Hindsight: today's ${c.origin.slice(0,2)}→${c.target.slice(0,2)} seasonal factor is ${pct(c.hindsight.seasonalFactor)}. With it the median would have been $${fmt(h)}m (error ${money(h-c.actual)}); the rest of the miss is underlying growth.`,'');
}
const md=lines.join('\n');
if(output){await fs.mkdir(output,{recursive:true});await fs.writeFile(output+'/backtest-diagnosis.md',md);await fs.writeFile(output+'/backtest-diagnosis.json',JSON.stringify({modelVersion:MODEL_VERSION,cases},null,2));}
console.log(md);
