// Read-only pre-demo check against the running server: versions, refresh off, prepared
// drafts, the frozen forecast and the figures quoted in the presentation.
import {DEFAULT_INPUT,MODEL_VERSION,percentileOf,simulate} from '../shared/minimed/model.js';
import {FORECAST_POLICY_VERSION} from '../shared/minimed/policy.js';
const base=(process.argv.includes('--base')?process.argv[process.argv.indexOf('--base')+1]:`http://127.0.0.1:${process.env.PORT||4100}`)+'/api/minimed';
const DECK={forecastId:'7402c0a2',q2:{p05:788.5,p50:829.1,p95:875.2},fy27:{p50:3394.6,guidance:3430,percentile:66},scenario:{76:923.5,69:878.2}};
const results=[];const check=(name,ok,detail)=>results.push({name,ok:Boolean(ok),detail});
const get=async path=>{const r=await fetch(base+path,{signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error(`${path} HTTP ${r.status}`);return r.json();};
const near=(a,b)=>Number.isFinite(a)&&Math.abs(a-b)<0.05;
try{
  const health=await get('/health');
  check('Server reachable',health.status==='ok',`storage ${health.storage}, data ${health.dataVersion}`);
  check('Model and policy',health.modelVersion==='1.6.0'&&health.policyVersion==='reference-1.2'&&health.modelVersion===MODEL_VERSION&&health.policyVersion===FORECAST_POLICY_VERSION,`${health.modelVersion} / ${health.policyVersion}`);
  const monitor=await get('/monitor');
  check('Automatic refresh off',!monitor.enabled,monitor.enabled?`every ${monitor.intervalHours}h — set MINIMED_REFRESH_HOURS=0 and restart`:'off');
  const {drafts}=await get('/ai/extractions');const prepared=drafts.filter(d=>d.generation?.replayedFrom&&d.status==='draft');
  check('Blocked Claude draft (unit errors)',prepared.some(d=>!d.validation.canApprove),`${prepared.filter(d=>!d.validation.canApprove).length} ready`);
  check('Passing Claude draft (needs review note)',prepared.some(d=>d.validation.canApprove),`${prepared.filter(d=>d.validation.canApprove).length} ready`);
  check('No approved imports',drafts.every(d=>d.status!=='approved'),'approval would change the data version');
  const research=await get('/research');const theses=research.theses||research.rows||[];
  check('Research thesis available',theses.length>0,`${theses.length} thesis(es)`);
  const {latest}=await get('/forecasts');const q2=latest.quarterly[0].revenue,fy27=latest.periodSums?.find(p=>p.period==='FY27')?.revenue;
  check('Frozen forecast is current',latest.id.startsWith(DECK.forecastId),latest.id.slice(0,12));
  check('Q2 FY27 median and range',['p05','p50','p95'].every(k=>near(Math.round(q2[k]*10)/10,DECK.q2[k])),`${q2.p50.toFixed(1)} (${q2.p05.toFixed(1)}–${q2.p95.toFixed(1)})`);
  const percentile=fy27&&percentileOf(fy27.grid,DECK.fy27.guidance);
  check('FY27 median and guidance percentile',fy27&&near(Math.round(fy27.p50*10)/10,DECK.fy27.p50)&&Math.round(percentile)===DECK.fy27.percentile,fy27?`${fy27.p50.toFixed(1)}, guidance at ${percentile.toFixed(1)}th`:'missing');
  const data=await get('/data');
  const scenario=Object.fromEntries([76,69].map(a=>[a,simulate(data,{...DEFAULT_INPUT,attachment:a}).quarterly.at(-1).revenue.p50]));
  check('Scenario lab attachment 76% → 69%',near(Math.round(scenario[76]*10)/10,DECK.scenario[76])&&near(Math.round(scenario[69]*10)/10,DECK.scenario[69]),`${scenario[76].toFixed(1)} → ${scenario[69].toFixed(1)}`);
}catch(e){check('Server reachable',false,`${e.message}. Start it with: npm start`);}
for(const r of results)console.log(`${r.ok?'PASS':'FAIL'}  ${r.name} — ${r.detail}`);
const failed=results.filter(r=>!r.ok).length;console.log(failed?`\n${failed} check(s) failed.`:'\nDemo ready.');process.exitCode=failed?1:0;
