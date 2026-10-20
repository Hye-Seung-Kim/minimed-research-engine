// Calls the same provider path as the UI, compares to the reviewed snapshot, never approves.
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {readEffectiveSnapshot as readSnapshot} from '../server/minimed/effective-snapshot.js';
import {readFiling,extractFiling} from '../server/minimed/filing-ai.js';
import {validateExtractionTarget,validateExtraction} from '../shared/minimed/extraction.js';
import {aiConfig} from '../server/minimed/llm.js';
const args=process.argv.slice(2);
const option=(name,fallback)=>{const i=args.indexOf(name);if(i<0)return fallback;if(!args[i+1]||args[i+1].startsWith('--'))throw Error(name+' requires a value');return args[i+1];};
try {
  const ai=aiConfig({provider:option('--provider',undefined)});if(!ai.configured)throw Error(`Configure ${ai.missing} in .env before live AI verification.`);
  const snapshot=await readSnapshot(),now=new Date().toISOString();
  const target=validateExtractionTarget({sourceId:option('--source','q1'),period:option('--period','Q1 FY27')},now.slice(0,10));
  const document=await readFiling(snapshot,target.sourceId);
  const result=await extractFiling(document,target,{provider:ai.provider});
  const validation=validateExtraction(result.fields,document,snapshot,target);
  const reference=snapshot.metrics.filter(m=>m.period===target.period&&m.sourceId===target.sourceId);
  const checks=reference.filter(m=>result.fields.some(f=>f.key===m.key)).map(m=>{const field=result.fields.find(f=>f.key===m.key);return {key:m.key,expected:m.value,unit:m.unit,actual:field.value,status:field.status,correct:field.status==='found'&&Math.abs(field.value-m.value)<1e-6&&field.unit===m.unit};});
  const report={checkedAt:now,classification:'live-provider-extraction-check-not-forecast-accuracy',source:{url:document.url,hash:document.hash},target,generation:result,validation,goldComparison:{reference:'Existing reviewed source-specific metrics; includes previously seen development examples, not an independent test set.',count:checks.length,correct:checks.filter(c=>c.correct).length,checks}};
  const output=resolve(option('--output','output/ai-check/'+ai.provider+'-'+now.replaceAll(':','-')));await mkdir(output,{recursive:true});await writeFile(output+'/report.json',JSON.stringify(report,null,2));await writeFile(output+'/source-blocks.json',JSON.stringify(document,null,2));
  console.log(JSON.stringify({output,model:result.model,checkedFields:checks.length,correct:checks.filter(c=>c.correct).length,canApprove:validation.canApprove,errors:validation.errors.length,note:'No approval or dataset write was performed.'},null,2));
}catch(e){
  const output=resolve(option('--output','output/ai-check/failed-'+new Date().toISOString().replaceAll(':','-')));
  await mkdir(output,{recursive:true});await writeFile(output+'/failure.json',JSON.stringify({checkedAt:new Date().toISOString(),status:'provider-check-failed',provider:(()=>{try{const c=aiConfig({provider:option('--provider',undefined)});return {name:c.label,model:c.model};}catch{return null;}})(),error:e.message,providerStatus:e.providerStatus||null,providerCode:e.providerCode||null,datasetChanged:false},null,2));
  console.error(e.message);console.log(JSON.stringify({output,status:'failed',datasetChanged:false}));process.exitCode=1;
}
