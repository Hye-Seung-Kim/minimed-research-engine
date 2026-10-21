import { useEffect, useState } from 'react';
import './filing-review.css';
const API='/api/minimed/ai/extractions';
async function request(path='',method='GET',value){
  const r=await fetch(API+path,{method,...(value===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(value)})});
  const data=await r.json();if(!r.ok)throw new Error(data.error||'Filing review request failed.');return data;
}
export function FilingReview({data,health,onApproved}) {
  const [catalog,setCatalog]=useState(null),[draft,setDraft]=useState(null),[sourceId,setSourceId]=useState('q1'),[period,setPeriod]=useState('Q1 FY27');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[dirty,setDirty]=useState(false),[ack,setAck]=useState(false);
  async function load(){try{setCatalog(await request());}catch(e){setError(e.message);}}
  useEffect(()=>{let active=true;request().then(v=>{if(active)setCatalog(v);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[]);
  async function action(fn){setBusy(true);setError('');setNotice('');try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}}
  const select=row=>{setDraft(structuredClone(row));setDirty(false);setAck(false);};
  const edit=(key,value)=>{setDraft(d=>({...d,[key]:value}));setDirty(true);setAck(false);};
  const field=(key,patch)=>{setDraft(d=>({...d,fields:d.fields.map(f=>f.key===key?{...f,...patch}:f)}));setDirty(true);setAck(false);};
  async function create(mode){await action(async()=>{const row=await request('','POST',{sourceId,period,mode});select(row);await load();setNotice(mode==='ai'?'AI draft created. Review every value and its source context.':'Manual review opened. No AI request was made.');});}
  async function save(){await action(async()=>{select(await request('/'+draft.id,'PUT',{revision:draft.revision,fields:draft.fields,promote:draft.promote,reviewNote:draft.reviewNote}));await load();setNotice('Review saved and checks rerun.');});}
  async function approve(){await action(async()=>{const result=await request('/'+draft.id+'/approve','POST',{revision:draft.revision,expectedDataVersion:data.version,acknowledge:ack});select(await request('/'+draft.id));await load();await onApproved();setNotice(result.warning||`Approved into dataset ${result.dataVersion}. Forecast ${result.forecastStatus}.`);});}
  const editable=draft?.status==='draft';
  return <section className="mm-panel mm-filing-review" aria-label="Filing extraction and review">
    <div className="mm-panel-head"><div><p className="mm-eyebrow">PUBLIC FILING → REVIEWED INPUT</p><h2>Filing extraction & review</h2></div><a href={API+'/export'} target="_blank" rel="noreferrer">Export review history</a></div>
    <p className="mm-description">Extract quarterly operating metrics with source citations, check the arithmetic, then approve a versioned input. AI proposals are drafts. Only an explicit review can change the dataset.</p>
    {!health.aiConfigured&&<p className="mm-callout">AI is not connected. Set {health.aiMissing||'ANTHROPIC_API_KEY'} in the local .env file and restart. Manual source review is available; it does not simulate an AI response.</p>}
    {error&&<p role="alert" className="mm-filing-error">{error}</p>}{notice&&<p role="status" className="mm-callout">{notice}</p>}
    <div className="mm-filing-create">
      <label>Public filing<select value={sourceId} onChange={e=>{setSourceId(e.target.value);const s=catalog?.sources.find(s=>s.id===e.target.value);if(s?.suggestedPeriod)setPeriod(s.suggestedPeriod);}} disabled={busy}>{catalog?.sources.map(s=><option key={s.id} value={s.id}>{s.name} · {s.publishedAt}</option>)}</select></label>
      <label>Target fiscal quarter<input value={period} onChange={e=>setPeriod(e.target.value)} placeholder="Q1 FY27" disabled={busy}/></label>
      <button className="mm-primary" disabled={busy||dirty||!health.aiConfigured||!catalog} onClick={()=>create('ai')}>{busy?'Working…':'Extract with AI'}</button>
      <button className="mm-secondary" disabled={busy||dirty||!catalog} onClick={()=>create('manual')}>Open manual review</button>
    </div>
    <p className="mm-fine">One request per click; up to 120,000 source characters and 8,000 output tokens. Public filing text is sent to {health.aiProvider?`${health.aiProvider.name} (${health.aiProvider.model})`:'the configured AI provider'} when AI extraction is selected. Table columns, fiscal periods and adjusted/GAAP definitions require a human check.</p>
    <div className="mm-filing-list" aria-label="Saved extraction drafts">{catalog?.drafts.map(row=><button key={row.id} className="mm-secondary" disabled={busy||dirty} aria-pressed={draft?.id===row.id} onClick={()=>select(row)}>{row.period} · {row.generation.provider} · {row.status} · r{row.revision}</button>)}<button className="mm-secondary" disabled={busy||dirty} onClick={load}>Reload reviews</button></div>
    {dirty&&<p role="status" className="mm-fine">Unsaved review edits. Save and recheck before approval or switching drafts.</p>}
    {draft&&<div className="mm-filing-draft">
      <div className="mm-panel-head"><h3>{draft.period} · {draft.status}</h3><span>Revision {draft.revision} · {draft.generation.provider}{draft.generation.model?` / ${draft.generation.model}`:''}{draft.generation.replayedFrom?' · loaded from a saved live run':''}</span></div>
      <p><a href={draft.document.url} target="_blank" rel="noreferrer">{draft.document.name} ↗</a> · published {draft.document.publishedAt} · SHA-256 {draft.document.hash.slice(0,12)}</p>
      {draft.document.truncated&&<p className="mm-filing-error">Only part of this document was supplied. Missing fields may be outside the extract. Review the original before approval.</p>}
      <details><summary>Source blocks ({draft.document.blocks.length})</summary><div className="mm-filing-blocks">{draft.document.blocks.map(b=><p key={b.id}><strong>{b.id}</strong> {b.text}</p>)}</div></details>
      <div className="mm-filing-metrics">{draft.fields.map(row=>{const spec=catalog?.fields.find(f=>f.key===row.key);return <article key={row.key}>
        <h4>{spec?.label||row.key} <small>{row.unit}</small></h4>
        {editable&&spec&&row.unit!==spec.unit&&<button className="mm-secondary" disabled={busy} onClick={()=>field(row.key,{unit:spec.unit})}>Use {spec.unit} · recheck value</button>}
        <div className="mm-filing-row"><label>Status<select disabled={!editable||busy} value={row.status} onChange={e=>field(row.key,{status:e.target.value,...(e.target.value==='found'?{}:{value:null})})}><option value="found">Found</option><option value="not-reported">Not reported</option><option value="ambiguous">Ambiguous</option></select></label>
        <label>Value<input type="number" step="any" disabled={!editable||busy||row.status!=='found'} value={row.value??''} onChange={e=>field(row.key,{value:e.target.value===''?null:Number(e.target.value)})}/></label>
        <label>Source block<input disabled={!editable||busy} value={row.blockId} onChange={e=>field(row.key,{blockId:e.target.value})} placeholder="b12"/></label></div>
        <label>Exact source quote<textarea disabled={!editable||busy} value={row.quote} onChange={e=>field(row.key,{quote:e.target.value})} rows={2}/></label>
        <details><summary>Show cited context</summary><p>{draft.document.blocks.find(b=>b.id===row.blockId)?.text||'Choose a source block above.'}</p></details>
        {!dirty&&draft.validation.errors.filter(e=>e.key===row.key).map((e,i)=><p className="mm-filing-error" key={i}>{e.message}</p>)}
      </article>;})}</div>
      <div className="mm-callout"><strong>{dirty?'Save to rerun validation':draft.validation.canApprove?'Mechanical checks passed · analyst review required':'Approval blocked · resolve errors'}</strong>
      {!dirty&&<><ul>{draft.validation.checks.map((c,i)=><li key={i}>{c.status.toUpperCase()} · {c.name}: {c.detail}</li>)}{draft.validation.errors.map((e,i)=><li key={'e'+i}>{e.key}: {e.message}</li>)}</ul><details><summary>Missing fields & review cautions ({draft.validation.warnings.length})</summary><ul>{draft.validation.warnings.map((w,i)=><li key={i}>{w.message}</li>)}</ul></details></>}</div>
      {editable&&<>
        <label className="mm-filing-check"><input type="checkbox" checked={draft.promote} disabled={busy} onChange={e=>edit('promote',e.target.checked)}/> Use this quarter as the forecast operating baseline</label>
        <p className="mm-fine">Baseline approval needs reported pump users, adjusted costs and any 14-week normalization inputs. Historical imports do not move the baseline.</p>
        <label>Review note<textarea value={draft.reviewNote} disabled={busy} onChange={e=>edit('reviewNote',e.target.value)} placeholder="Record period, geography, table-column and accounting-basis checks."/></label>
        <div className="mm-filing-actions"><button className="mm-secondary" disabled={busy||!dirty} onClick={save}>Save edits & recheck</button><button className="mm-secondary" disabled={busy||!dirty} onClick={()=>action(async()=>{select(await request('/'+draft.id));})}>Discard unsaved edits</button><button className="mm-secondary" disabled={busy||dirty} onClick={()=>action(async()=>{select(await request('/'+draft.id+'/reject','POST',{revision:draft.revision}));await load();})}>Reject draft</button></div>
        <label className="mm-filing-check"><input type="checkbox" disabled={busy||dirty||!draft.validation.canApprove} checked={ack} onChange={e=>setAck(e.target.checked)}/> I checked the original source, fiscal period, units and accounting basis, including all differences from existing data.</label>
        <button className="mm-primary" disabled={busy||dirty||!ack||!draft.reviewNote.trim()||!draft.validation.canApprove} onClick={approve}>{busy?'Working…':draft.promote?'Approve data & update baseline':'Approve operating history'}</button>
      </>}
      {draft.approval&&<p className="mm-fine">Approved {draft.approval.approvedAt} · {draft.approval.fromVersion} → {draft.approval.toVersion}. The original draft and revisions are retained.</p>}
    </div>}
  </section>;
}
