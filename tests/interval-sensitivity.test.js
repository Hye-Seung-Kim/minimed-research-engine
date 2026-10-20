import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { random, simulate, MODEL_VERSION } from '../shared/minimed/model.js';
import { forecastPolicy } from '../shared/minimed/policy.js';
import { intervalSensitivity } from '../shared/minimed/interval-sensitivity.js';
import { revenueShocks } from '../shared/minimed/shocks.js';
const snapshot=JSON.parse(readFileSync(new URL('../data/minimed/snapshot.json',import.meta.url)));
const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
const covariance=(a,b)=>{const ma=mean(a),mb=mean(b);return mean(a.map((v,i)=>(v-ma)*(b[i]-mb)));};
test('diagnostic shocks reproduce the reference Gaussian stream and preserve one-quarter draws',()=>{
 const gaussian=r=>Math.sqrt(-2*Math.log(Math.max(r(),1e-12)))*Math.cos(2*Math.PI*r());
 const r=random(120), expected=[];let level=0;
 for(let i=0;i<8;i++)expected.push(Math.exp(level+=.03*gaussian(r)));
 const run=id=>revenueShocks({sigma:.03,quarters:8,rng:random(120),regimeRng:random(210),scenario:id});
 assert.deepEqual(run('independent'),expected);
 assert.equal(run('persistent')[0],expected[0]);
 assert.equal(run('reversing')[0],expected[0]);
 assert.throws(()=>run('invented'),/Unknown/);
});
test('persistent and reversing innovation streams have their specified correlation and marginal variance',()=>{
 for(const [id,rho] of [['independent',0],['persistent',.5],['reversing',-.3]]){
  const q1=[],q2=[];
  for(let i=0;i<15000;i++){
   const values=revenueShocks({sigma:1,quarters:2,rng:random(i+1),scenario:id});
   const a=Math.log(values[0]),b=Math.log(values[1])-a;q1.push(a);q2.push(b);
  }
  const variance=covariance(q2,q2),cor=covariance(q1,q2)/Math.sqrt(covariance(q1,q1)*variance);
  assert.ok(Math.abs(cor-rho)<.025,`${id} correlation ${cor}`);
  assert.ok(Math.abs(variance-1)<.04,`${id} variance ${variance}`);
 }
});
test('rare scale mixture keeps unit innovation variance and has heavier fourth moments',()=>{
 const xs=[];
 for(let i=0;i<18000;i++) xs.push(Math.log(revenueShocks({sigma:1,quarters:1,rng:random(i+9),regimeRng:random(i+90009),scenario:'mixed'})[0]));
 assert.ok(Math.abs(covariance(xs,xs)-1)<.05);
 assert.ok(mean(xs.map(x=>x**4))>4);
});
test('all interval stress rows share parameter paths; longer-horizon persistence changes the range',()=>{
 const input=forecastPolicy(snapshot).input;
 const s=intervalSensitivity(snapshot,input);
 assert.equal(s.status,'assumption-stress');assert.equal(s.paths,1000);assert.equal(s.scenarios.length,4);
 const independent=s.scenarios[0],persistent=s.scenarios[1],reversing=s.scenarios[2];
 assert.deepEqual(independent.horizons[0],persistent.horizons[0]);
 const width=row=>row.horizons.at(-1).p95-row.horizons.at(-1).p05;
 assert.ok(width(persistent)>width(independent));assert.ok(width(reversing)<width(independent));
 const reference=simulate(snapshot,{...input,paths:1000},{internal:true});
 assert.equal(independent.horizons[0].p50,reference.quarterly[0].revenue.p50);
 assert.equal(reference.modelVersion,MODEL_VERSION);
});
