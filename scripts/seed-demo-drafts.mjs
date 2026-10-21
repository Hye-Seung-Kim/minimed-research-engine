// Loads recorded live Claude extractions as review drafts so a demo does not depend on a
// network call. No new AI request and no approval; drafts never change the dataset.
import {readFile} from 'node:fs/promises';
import {createStore} from '../server/minimed/store.js';
import {readEffectiveSnapshot} from '../server/minimed/effective-snapshot.js';
import {createExtractionService} from '../server/minimed/extraction-service.js';
const runs=['output/ai-check/anthropic-q1-fy27','output/ai-check/anthropic-q1-fy27-unit-rule'];
const snapshot=await readEffectiveSnapshot(),store=await createStore();
try{
  const existing=new Set((await store.list('extraction-drafts')).map(d=>d.generation?.replayedFrom).filter(Boolean));
  for(const run of runs){
    if(existing.has(run)){console.log(`skip ${run}: draft already loaded`);continue;}
    const report=JSON.parse(await readFile(run+'/report.json','utf8')),document=JSON.parse(await readFile(run+'/source-blocks.json','utf8'));
    if(report.source.hash!==document.hash)throw Error(`${run}: source hash mismatch`);
    const service=createExtractionService({store,getSnapshot:()=>snapshot,withSnapshotWrite:fn=>fn(),commitSnapshot:()=>{throw Error('Seeding never commits a snapshot.');},
      readDocument:async()=>document,
      extract:async()=>({fields:report.generation.fields,provider:report.generation.provider,model:report.generation.model,version:report.generation.version,usage:report.generation.usage,replayedFrom:run})});
    const row=await service.create({sourceId:report.target.sourceId,period:report.target.period});
    console.log(`loaded ${run} → draft ${row.id} (${row.validation.canApprove?'checks pass':`${row.validation.errors.length} blocking errors`})`);
  }
}finally{await store.close();}
