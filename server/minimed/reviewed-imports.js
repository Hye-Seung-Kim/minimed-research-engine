import { hashText } from './filing-ai.js';
import { EXTRACTION_FIELDS } from '../../shared/minimed/extraction.js';
import { quarterlyHistory } from '../../shared/minimed/history.js';
// Approval records are the durable ledger. Reapply them after collection and on restart.
export function applyReviewedImports(snapshot,imports) {
  const next=structuredClone(snapshot);const applied=new Set(next.reviewedImportIds||[]);
  for(const record of [...imports].sort((a,b)=>(a.sequence||0)-(b.sequence||0)||a.approvedAt.localeCompare(b.approvedAt)||a.id.localeCompare(b.id))){
    if(applied.has(record.id))continue;
    const {period,end,document,fields,promote}=record;
    const sourceId=`reviewed-${record.id}`;
    const values=Object.fromEntries(fields.filter(f=>f.status==='found').map(f=>[f.key,['attachment','organicGrowth','extraWeekLow','extraWeekHigh'].includes(f.key)?f.value/100:f.value]));
    const existing=next.panel.find(p=>p.period===period);
    const row={...existing,...values,period,end,frequency:'quarterly',availableAt:document.publishedAt,sourceId,reviewedAt:record.approvedAt,reviewId:record.id};
    next.panel=next.panel.filter(p=>p.period!==period).concat(row).sort((a,b)=>a.end.localeCompare(b.end)||a.frequency.localeCompare(b.frequency));
    const keys=new Set(fields.filter(f=>f.status==='found').map(f=>f.key));
    next.metrics=next.metrics.filter(m=>m.period!==period||!keys.has(m.key));
    for(const f of fields.filter(f=>f.status==='found')){
      const spec=EXTRACTION_FIELDS.find(s=>s.key===f.key);
      next.metrics.push({id:`${period}:${f.key}`,period,key:f.key,label:spec.label,value:f.value,unit:f.unit,geography:'Worldwide',classification:'Observed',sourceId,url:document.url,documentDate:document.publishedAt,excerpt:f.quote,blockId:f.blockId,extraction:'AI draft reviewed and approved by analyst',reviewedAt:record.approvedAt,reviewId:record.id});
    }
    next.sources.push({id:sourceId,name:`Reviewed ${period} · ${document.name}`,kind:'Reviewed import',url:document.url,date:document.publishedAt,hash:document.hash,status:'ok',retrievedAt:record.approvedAt});
    if(promote)next.baseline={...row,installedBasePeriod:period,bridgeQuarters:0,sourceIds:[sourceId],classification:'Observed',note:`${period} operating baseline approved ${record.approvedAt}; inputs are cited in reviewed import ${record.id}.`};
    applied.add(record.id);
  }
  if(applied.size===(snapshot.reviewedImportIds||[]).length)return snapshot;
  next.reviewedImportIds=[...applied];
  // Hash from the collected version so one-by-one approval and restart replay agree.
  next.reviewedBaseVersion=snapshot.reviewedBaseVersion||snapshot.version;
  next.version=hashText(JSON.stringify({base:next.reviewedBaseVersion,imports:next.reviewedImportIds})).slice(0,16);
  const last=imports.filter(i=>applied.has(i.id)).map(i=>i.approvedAt).sort().at(-1);
  if(last&&last>next.retrievedAt)next.retrievedAt=last;
  next.quarterlyRevenueHistory=quarterlyHistory(next);
  next.limitations=next.limitations.map(s=>s.startsWith('The model baseline is pinned')?`The operating baseline is ${next.baseline.period}; new periods need reviewed operating inputs and explicit baseline approval.`:s);
  return next;
}
