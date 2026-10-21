import { randomUUID } from 'node:crypto';
import { blankExtraction, validateExtractionTarget, validateExtraction, EXTRACTION_FIELDS } from '../../shared/minimed/extraction.js';
import { readFiling, filingSources, extractFiling } from './filing-ai.js';
import { applyReviewedImports } from './reviewed-imports.js';
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
export function createExtractionService({store,getSnapshot,withSnapshotWrite,commitSnapshot,afterApproval=async()=>{},readDocument=readFiling,extract=extractFiling,clock=()=>new Date()}) {
  let running=false,writing=Promise.resolve();
  const serialized=fn=>{const result=writing.then(fn);writing=result.catch(()=>{});return result;};
  const today=()=>clock().toISOString().slice(0,10);
  async function get(id) {
    const row=await store.get('extraction-drafts',id);if(!row)throw fail('Extraction not found.',404);
    const decision=await store.get('reviewed-imports',id);
    const validation=decision?.validation||validateExtraction(row.fields,row.document,getSnapshot(),row);
    return {...row,status:decision?'approved':row.status,approval:decision?{approvedAt:decision.approvedAt,fromVersion:decision.fromVersion,toVersion:decision.toVersion,promote:decision.promote}:null,validation};
  }
  const checkRevision=(row,revision)=>{if(row.status!=='draft')throw fail('Only draft extractions can be changed.',409);if(row.revision!==revision)throw fail('This extraction changed. Reload before editing.',409);};
  return {
    async list(){return {sources:filingSources(getSnapshot()).map(({id,name,url,date,suggestedPeriod})=>({id,name,url,publishedAt:date,suggestedPeriod})),drafts:await Promise.all((await store.list('extraction-drafts')).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).map(r=>get(r.id))),fields:EXTRACTION_FIELDS,running};},
    get,
    async create(input){
      if(running)throw fail('An extraction is already running.',429);
      const captured=getSnapshot(),target=validateExtractionTarget(input,today());
      if(!['ai','manual'].includes(input.mode||'ai'))throw fail('Choose AI extraction or manual review.');
      running=true;
      try{
        const document=await readDocument(captured,target.sourceId);
        if(!document.publishedAt||document.publishedAt>today()||document.publishedAt<target.end)throw fail('Source publication date does not support this completed quarter.');
        const generated=input.mode==='manual'?{fields:blankExtraction(),provider:'manual',model:null,usage:null}:await extract(document,target);
        const row={id:randomUUID(),createdAt:clock().toISOString(),revision:1,status:'draft',dataVersion:captured.version,...target,document,fields:generated.fields,generation:{provider:generated.provider,model:generated.model,version:generated.version||null,usage:generated.usage,...(generated.replayedFrom?{replayedFrom:generated.replayedFrom}:{})},promote:false,reviewNote:''};
        // Invalid content stays visibly blocked for correction; malformed shapes cannot render.
        if(!Array.isArray(row.fields)||row.fields.length!==EXTRACTION_FIELDS.length||EXTRACTION_FIELDS.some(f=>row.fields.filter(r=>r?.key===f.key).length!==1))throw fail('Extraction returned incomplete metric rows.',502);
        for(const r of row.fields)if(typeof r.unit!=='string'||typeof r.quote!=='string'||typeof r.blockId!=='string'||!['found','not-reported','ambiguous'].includes(r.status)||!(r.value===null||typeof r.value==='number'))throw fail('Extraction returned malformed values.',502);
        await store.put('extraction-drafts',row.id,row);await store.put('extraction-revisions',`${row.id}:1`,row);
        return get(row.id);
      }finally{running=false;}
    },
    update(id,input){return serialized(async()=>{
      const row=await get(id);checkRevision(row,input.revision);
      if(!Array.isArray(input.fields)||input.fields.length!==EXTRACTION_FIELDS.length||EXTRACTION_FIELDS.some(f=>input.fields.filter(r=>r?.key===f.key).length!==1))throw fail('Supply one entry for every metric.');
      const fields=input.fields.map(r=>({key:r.key,status:r.status,value:r.value,unit:r.unit,blockId:r.blockId,quote:r.quote}));
      const shape=fields.every(r=>['found','not-reported','ambiguous'].includes(r.status)&&typeof r.unit==='string'&&typeof r.quote==='string'&&r.quote.length<=2000&&typeof r.blockId==='string'&&(r.value===null||typeof r.value==='number'&&Number.isFinite(r.value)));
      if(!shape||typeof input.promote!=='boolean'||typeof input.reviewNote!=='string'||input.reviewNote.length>2000)throw fail('Invalid review edits.');
      const next={...row,fields,promote:input.promote,reviewNote:input.reviewNote,revision:row.revision+1,updatedAt:clock().toISOString()};delete next.validation;delete next.approval;
      await store.put('extraction-drafts',id,next);await store.put('extraction-revisions',`${id}:${next.revision}`,next);return get(id);
    });},
    reject(id,input){return serialized(async()=>{
      const row=await get(id);checkRevision(row,input.revision);
      const next={...row,status:'rejected',revision:row.revision+1,updatedAt:clock().toISOString()};delete next.validation;delete next.approval;
      await store.put('extraction-drafts',id,next);await store.put('extraction-revisions',`${id}:${next.revision}`,next);return get(id);
    });},
    approve(id,input){return serialized(async()=>{
      const result=await withSnapshotWrite(async()=>{
        const row=await get(id);checkRevision(row,input.revision);
        const current=getSnapshot();
        if(input.expectedDataVersion!==current.version)throw fail('Source data changed. Reload and recheck this extraction before approval.',409);
        if(input.acknowledge!==true||!row.reviewNote.trim())throw fail('Confirm source review and add a review note before approval.');
        const validation=validateExtraction(row.fields,row.document,current,row);
        if(!validation.canApprove)throw fail('Resolve extraction validation errors before approval.');
        const record={id,sequence:(await store.list('reviewed-imports')).length+1,approvedAt:clock().toISOString(),fromVersion:current.version,period:row.period,end:row.end,fields:row.fields,document:row.document,promote:row.promote,reviewNote:row.reviewNote,generation:row.generation,draftRevision:row.revision,validation};
        const next=applyReviewedImports(current,[record]);record.toVersion=next.version;
        await store.put('snapshots',next.version,next);
        // One ledger write commits the approval. Draft status is derived from it on restart.
        await store.put('reviewed-imports',id,record);
        commitSnapshot(next);
        return {id,approvedAt:record.approvedAt,dataVersion:next.version,baselinePeriod:next.baseline.period};
      });
      try{await afterApproval();return {...result,forecastStatus:'ready'};}catch{return {...result,forecastStatus:'pending',warning:'Approval is saved. Forecast recalculation failed; retry the forecast after resolving the server error.'};}
    });},
    async export(){return {generatedAt:clock().toISOString(),drafts:await store.list('extraction-drafts'),revisions:await store.list('extraction-revisions'),approvals:await store.list('reviewed-imports')};},
  };
}
