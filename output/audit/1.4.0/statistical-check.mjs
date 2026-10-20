import fs from 'node:fs';
import {estimateSeasonality,estimateRevenueVolatility} from '/Users/hyeseung/work/minimed-growth-engine/shared/minimed/seasonality.js';
import {random} from '/Users/hyeseung/work/minimed-growth-engine/shared/minimed/model.js';
import {quarterlyHistory} from '/Users/hyeseung/work/minimed-growth-engine/shared/minimed/history.js';
const base=JSON.parse(fs.readFileSync('/Users/hyeseung/work/minimed-growth-engine/.minimed/snapshot.json'));
const dates=quarterlyHistory(base).map(r=>({period:r.period,end:r.end}));
const rng=random(918273),normal=()=>Math.sqrt(-2*Math.log(Math.max(rng(),1e-12)))*Math.cos(2*Math.PI*rng());
const runs=10000,trueSigma=0.03;let covers=0, rawCovers=0,total=0;
for(let k=0;k<runs;k++){
 let log=7;
 const panel=dates.map(d=>{log+=0.02+trueSigma*normal();return {...d,frequency:'quarterly',availableAt:'2026-10-19',revenue:Math.exp(log)};});
 const snap={retrievedAt:'2026-10-19T23:00:00Z',baseline:{period:'Q1 FY27'},panel};
 const season=estimateSeasonality(snap,0,0),v=estimateRevenueVolatility(snap,season,0,0),raw=estimateRevenueVolatility(snap,{status:'unavailable'},0,0);
 covers+=v.sigma>=trueSigma;rawCovers+=raw.sigma>=trueSigma;total+=v.sigma;
}
console.log(JSON.stringify({experiment:'Synthetic log-random-walk revenue with independent Gaussian quarter shocks; same seven-quarter calendar, zero true seasonality, fitted seasonal adjustment as production',runs,trueSigma,fittedSeasonalUpperBoundCoverage:covers/runs,noSeasonalEstimationControlCoverage:rawCovers/runs,averageEstimatedBound:total/runs,nominalClaim:0.9},null,2));
