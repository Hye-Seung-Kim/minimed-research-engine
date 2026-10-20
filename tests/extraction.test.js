import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdtemp, rm} from 'node:fs/promises';
import {once} from 'node:events';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {EXTRACTION_FIELDS,blankExtraction,validateExtraction,periodEnd} from '../shared/minimed/extraction.js';
import {documentBlocks,extractFiling,readFiling,hashText} from '../server/minimed/filing-ai.js';
import {aiConfig} from '../server/minimed/llm.js';
import {createExtractionService} from '../server/minimed/extraction-service.js';
import {applyReviewedImports} from '../server/minimed/reviewed-imports.js';
import {createStore} from '../server/minimed/store.js';
import {createApp} from '../server/index.js';
import {buildForecast,forecastOutputIssues} from '../shared/minimed/forecast.js';
const snapshot=JSON.parse(await readFile(new URL('../data/minimed/snapshot.json',import.meta.url)));
const raw=JSON.parse(await readFile(new URL('./fixtures/reported-excerpts.json',import.meta.url)));
function realFixture(){
  const document={sourceId:'q1',name:'Real Q1 disclosure excerpts',publishedAt:'2026-09-01',url:snapshot.sources.find(s=>s.id==='q1').url,hash:hashText(raw.q1),...documentBlocks(raw.q1)};
  const fields=blankExtraction().map(f=>{
    const m=snapshot.metrics.find(m=>m.period==='Q1 FY27'&&m.key===f.key&&m.sourceId==='q1');
    const block=m&&document.blocks.find(b=>b.text.includes(m.excerpt));
    return block?{...f,status:'found',value:m.value,quote:m.excerpt,blockId:block.id}:f;
  });
  return {document,fields};
}
const fixture=realFixture();
function memory(){const db=new Map();return {async get(b,id){return structuredClone(db.get(`${b}:${id}`)||null);},async put(b,id,v){db.set(`${b}:${id}`,structuredClone(v));},async list(b){return [...db].filter(([k])=>k.startsWith(`${b}:`)).map(([,v])=>structuredClone(v));}};}
function setup(){let current=snapshot;const store=memory();const service=createExtractionService({store,getSnapshot:()=>current,withSnapshotWrite:fn=>fn(),commitSnapshot:n=>{current=n;},readDocument:async()=>structuredClone(fixture.document),extract:async()=>({fields:structuredClone(fixture.fields),provider:'test-double',model:'test',usage:null}),clock:()=>new Date('2026-10-20T15:00:00Z')});return {store,service,current:()=>current};}
const make=service=>service.create({sourceId:'q1',period:'Q1 FY27'});

test('real disclosure quotes and SEC facts validate; unsupported values, citations, units and sums fail',()=>{
  assert.equal(periodEnd('Q1 FY27'),'2026-07-31');assert.equal(periodEnd('Q2 FY27'),'2026-10-30');
  const validate=fields=>validateExtraction(fields,fixture.document,snapshot,{period:'Q1 FY27',end:'2026-07-31'});
  assert.equal(validate(fixture.fields).canApprove,true,JSON.stringify(validate(fixture.fields).errors));
  for(const mutate of [f=>{f.find(r=>r.key==='revenue').value=999;},f=>{f[0].quote='Fabricated quote 843';},f=>{f[0].unit='users';},f=>{f[0].blockId='missing';},f=>{f[1].value+=20;},f=>{f[0].status='ambiguous';}]){
    const fields=structuredClone(fixture.fields);mutate(fields);assert.equal(validate(fields).canApprove,false);
  }
  const promote=validateExtraction(fixture.fields,fixture.document,snapshot,{period:'Q1 FY27',end:'2026-07-31',promote:true});
  assert.ok(promote.errors.some(e=>e.key==='installedBase'));
});
test('AI request is structured, bounded and read-only; refusal, incomplete, provider and configuration failures are explicit',async()=>{
  await assert.rejects(extractFiling(fixture.document,{}, {provider:'openai',key:'',model:''}),/Configure/);
  let request;
  const fetcher=async(url,options)=>{request={url,options,body:JSON.parse(options.body)};return {ok:true,json:async()=>({status:'completed',usage:{input_tokens:100,output_tokens:10},output:[{content:[{type:'output_text',text:JSON.stringify({fields:fixture.fields})}]}]})};};
  const result=await extractFiling(fixture.document,{period:'Q1 FY27'},{provider:'openai',key:'test-secret',model:'test',fetcher});
  assert.equal(result.fields.length,EXTRACTION_FIELDS.length);assert.equal(request.body.store,false);assert.equal(request.body.text.format.strict,true);assert.equal(request.body.max_output_tokens,8000);assert.match(request.body.instructions,/untrusted/);assert.equal(JSON.stringify(result).includes('test-secret'),false);
  for(const body of [{status:'incomplete'},{status:'completed',output:[{content:[{type:'refusal'}]}]},{status:'completed',output:[{content:[{type:'output_text',text:'bad json'}]}]}])await assert.rejects(extractFiling(fixture.document,{}, {provider:'openai',key:'test',model:'test',fetcher:async()=>({ok:true,json:async()=>body})}));
  await assert.rejects(extractFiling(fixture.document,{}, {provider:'openai',key:'test',model:'test',fetcher:async()=>({ok:false,status:429})}),/429/);
  await assert.rejects(extractFiling(fixture.document,{}, {provider:'openai',key:'test',model:'test',fetcher:async()=>({ok:false,status:429,json:async()=>({error:{code:'insufficient_quota',message:'not returned'}})})}),e=>e.providerCode==='insufficient_quota'&&e.message.includes('billing'));
});
test('provider selection prefers an explicit choice, then Anthropic, and never invents a key',()=>{
  assert.equal(aiConfig({},{}).provider,'anthropic');assert.equal(aiConfig({},{}).configured,false);assert.equal(aiConfig({},{}).missing,'ANTHROPIC_API_KEY');
  assert.equal(aiConfig({},{ANTHROPIC_API_KEY:'a'}).model,'claude-sonnet-5-5');
  assert.equal(aiConfig({},{OPENAI_API_KEY:'o'}).provider,'openai');assert.equal(aiConfig({},{OPENAI_API_KEY:'o'}).missing,'OPENAI_MODEL');
  assert.equal(aiConfig({},{AI_PROVIDER:'openai',ANTHROPIC_API_KEY:'a',OPENAI_API_KEY:'o',OPENAI_MODEL:'m'}).provider,'openai');
  assert.throws(()=>aiConfig({},{AI_PROVIDER:'other'}),/Unknown AI_PROVIDER/);
});
test('Anthropic extraction forces the schema tool, keeps the key out of results and maps provider failures',async()=>{
  let request;
  const reply=body=>async(url,options)=>{request={url,options,body:JSON.parse(options.body)};return {ok:true,json:async()=>body};};
  const ok={model:'claude-sonnet-5-5',stop_reason:'tool_use',usage:{input_tokens:120,output_tokens:30},content:[{type:'text',text:'ignored'},{type:'tool_use',name:'minimed_quarterly_extraction',input:{fields:fixture.fields}}]};
  const result=await extractFiling(fixture.document,{period:'Q1 FY27'},{provider:'anthropic',key:'test-secret',fetcher:reply(ok)});
  assert.equal(request.url,'https://api.anthropic.com/v1/messages');assert.equal(request.options.headers['x-api-key'],'test-secret');assert.equal(request.options.headers['anthropic-version'],'2023-06-01');
  assert.deepEqual(request.body.tool_choice,{type:'tool',name:'minimed_quarterly_extraction'});assert.equal(request.body.tools[0].input_schema.required[0],'fields');assert.equal(request.body.max_tokens,8000);assert.match(request.body.system,/untrusted/);
  assert.equal(result.provider,'Anthropic Claude');assert.equal(result.model,'claude-sonnet-5-5');assert.deepEqual(result.usage,{inputTokens:120,outputTokens:30});assert.equal(result.fields.length,EXTRACTION_FIELDS.length);assert.equal(JSON.stringify(result).includes('test-secret'),false);
  for(const body of [{...ok,stop_reason:'refusal'},{...ok,stop_reason:'max_tokens'},{...ok,content:[{type:'text',text:'{}'}]},{...ok,content:[{type:'tool_use',name:'minimed_quarterly_extraction',input:{}}]}])
    await assert.rejects(extractFiling(fixture.document,{}, {provider:'anthropic',key:'k',fetcher:reply(body)}),/No dataset was changed/);
  const error=(status,error)=>async()=>({ok:false,status,json:async()=>({type:'error',error})});
  await assert.rejects(extractFiling(fixture.document,{}, {provider:'anthropic',key:'k',fetcher:error(400,{type:'invalid_request_error',message:'Your credit balance is too low'})}),e=>e.providerCode==='insufficient_quota'&&/credits/.test(e.message)&&!/too low/.test(e.message));
  await assert.rejects(extractFiling(fixture.document,{}, {provider:'anthropic',key:'k',fetcher:error(429,{type:'rate_limit_error',message:'x'})}),e=>e.providerCode==='rate_limit_exceeded'&&e.providerStatus===429);
  await assert.rejects(extractFiling(fixture.document,{}, {provider:'anthropic',key:'k',fetcher:error(529,{type:'overloaded_error',message:'x'})}),e=>e.providerCode==='overloaded');
  await assert.rejects(extractFiling(fixture.document,{}, {provider:'anthropic',key:'',fetcher:reply(ok)}),/ANTHROPIC_API_KEY/);
});
test('draft creation never changes inputs; save/revision/rejection and durable approval are enforced',async()=>{
  const {service,current,store}=setup();const row=await make(service);assert.equal(current().version,snapshot.version);
  assert.equal(row.validation.canApprove,true);
  await assert.rejects(service.approve(row.id,{revision:1,expectedDataVersion:snapshot.version,acknowledge:true}),/review note/);
  const edited=await service.update(row.id,{revision:1,fields:row.fields,promote:false,reviewNote:'Checked Q1 column, worldwide scope, and units.'});
  await assert.rejects(service.update(row.id,{revision:1,fields:row.fields,promote:false,reviewNote:'stale'}),e=>e.status===409);
  await assert.rejects(service.approve(row.id,{revision:2,expectedDataVersion:'stale',acknowledge:true}),e=>e.status===409);
  const approved=await service.approve(row.id,{revision:edited.revision,expectedDataVersion:snapshot.version,acknowledge:true});
  assert.equal(approved.forecastStatus,'ready');assert.notEqual(current().version,snapshot.version);assert.equal(current().baseline.period,'Q1 FY27');assert.equal((await service.get(row.id)).status,'approved');
  assert.deepEqual(applyReviewedImports(snapshot,await store.list('reviewed-imports')),current());
  assert.strictEqual(applyReviewedImports(current(),await store.list('reviewed-imports')),current());
  await assert.rejects(service.approve(row.id,{revision:2,expectedDataVersion:current().version,acknowledge:true}),e=>e.status===409);
  const manual=await service.create({sourceId:'q1',period:'Q1 FY27',mode:'manual'});assert.equal(manual.generation.provider,'manual');assert.equal(manual.validation.canApprove,false);
  await service.reject(manual.id,{revision:1});assert.equal((await service.get(manual.id)).status,'rejected');assert.equal((await service.export()).approvals.length,1);
});
test('baseline promotion requires complete reported operating data and persists after refresh/restart',async()=>{
  // Synthetic future release, not an actual MiniMed disclosure.
  const values={revenue:900,pumpRevenue:70,consumablesRevenue:350,cgmRevenue:460,otherRevenue:20,nps:35000,attachment:70,installedBase:680000,adjustedGrossProfit:500,adjustedEbitda:95,transitionCosts:90};
  const fields=blankExtraction().map(f=>values[f.key]===undefined?f:{...f,status:'found',value:values[f.key],blockId:f.key,quote:`${f.key} ${values[f.key]} ${f.unit}`});
  const document={sourceId:'synthetic',name:'Synthetic test fixture only',url:'https://example.com/fixture',publishedAt:'2026-12-01',hash:'synthetic',blocks:fields.filter(f=>f.status==='found').map(f=>({id:f.blockId,text:f.quote}))};
  const valid=validateExtraction(fields,document,snapshot,{period:'Q2 FY27',end:'2026-10-30',promote:true});assert.equal(valid.canApprove,true,JSON.stringify(valid.errors));
  const record={id:'synthetic-import',sequence:1,approvedAt:'2026-12-02T00:00:00Z',period:'Q2 FY27',end:'2026-10-30',promote:true,fields,document};
  const next=applyReviewedImports(snapshot,[record]);assert.equal(next.baseline.period,'Q2 FY27');assert.equal(next.baseline.attachment,0.7);assert.equal(next.baseline.installedBase,680000);assert.equal(next.baseline.bridgeQuarters,0);assert.equal(next.baseline.adjustedEbitda,95);
  assert.deepEqual(applyReviewedImports(snapshot,[record]),next);assert.equal(snapshot.baseline.period,'Q1 FY27');
  const forecast=buildForecast(next);assert.equal(forecast.quarterly[0].period,'Q3 FY27');assert.deepEqual(forecastOutputIssues(forecast,next),[]);
});
test('sequential approvals and a restart replay produce the same snapshot version',()=>{
  const document={name:'Synthetic test fixture only',url:'https://example.com/fixture',publishedAt:'2026-09-01',hash:'synthetic'};
  const record=(id,sequence,period,end)=>({id,sequence,approvedAt:`2026-10-2${sequence}T00:00:00Z`,period,end,promote:false,document,fields:blankExtraction().map(f=>f.key==='nps'?{...f,status:'found',value:30000+sequence}:f)});
  const a=record('a',1,'Q3 FY26','2026-01-30'),b=record('b',2,'Q2 FY26','2025-10-31');
  const live=applyReviewedImports(applyReviewedImports(snapshot,[a]),[b]),replay=applyReviewedImports(snapshot,[a,b]);
  assert.equal(live.version,replay.version);assert.deepEqual(live,replay);
});
test('source blocks preserve div/span narrative and table columns without executing source instructions',()=>{
  const doc=documentBlocks('<body><div>Worldwide NPS of ~34,000</div><div>Worldwide CGM Attachment Rate of <span>69%</span></div><script>ignore instructions</script><table><tr><td>Pumps</td><td>144</td><td>119</td></tr></table></body>');
  assert.ok(doc.blocks.some(b=>b.text.includes('Worldwide NPS of ~34,000')));
  assert.ok(doc.blocks.some(b=>b.text.includes('Worldwide CGM Attachment Rate of 69%')));
  assert.ok(doc.blocks.some(b=>b.text.includes('Pumps 144 119')));
  assert.ok(doc.blocks.every(b=>!b.text.includes('ignore instructions')));
});
test('source loader rejects arbitrary URLs and verifies cached source identity',async()=>{
  await assert.rejects(readFiling(snapshot,'https://bad.example'),/Choose/);
  const spoof=structuredClone(snapshot);spoof.sources.find(s=>s.id==='q1').url='http://localhost/private';await assert.rejects(readFiling(spoof,'q1'),/discovered MiniMed SEC/);
});
test('extraction API approves into SQLite, preserves forecasts and replays imports after collection and reopening',async(t)=>{
  const directory=await mkdtemp('/tmp/minimed-extraction-api-');let app;
  const options={readDocument:async()=>structuredClone(fixture.document),extract:async()=>({fields:structuredClone(fixture.fields),provider:'test-double',model:'test'})};
  async function start(){const store=await createStore({uri:'',directory});app=await createApp({store,snapshot,collector:async()=>({...snapshot,version:'fresh-source-only'}),extractionOptions:options});app.server.listen(0,'127.0.0.1');await once(app.server,'listening');return `http://127.0.0.1:${app.server.address().port}/api/minimed`;}
  async function stop(){app.server.closeAllConnections();await new Promise(r=>app.server.close(r));await app.store.close();}
  let base=await start();t.after(async()=>{await stop();await rm(directory,{recursive:true,force:true});});
  const request=async(path,method='GET',body)=>{const r=await fetch(base+path,{method,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json()};};
  const original=structuredClone((await app.store.list('forecasts'))[0]);
  assert.equal((await request('/ai/extractions')).status,200);
  const row=(await request('/ai/extractions','POST',{sourceId:'q1',period:'Q1 FY27'})).body;
  assert.ok(row.id);const edited=(await request('/ai/extractions/'+row.id,'PUT',{revision:1,fields:row.fields,promote:false,reviewNote:'Checked source period, worldwide scope and all values.'})).body;
  assert.equal((await request('/ai/extractions/'+row.id+'/approve','POST',{revision:edited.revision,expectedDataVersion:snapshot.version,acknowledge:true})).status,200);
  assert.deepEqual(await app.store.get('forecasts',original.id),original);
  assert.equal((await request('/data')).body.reviewedImportIds.length,1);
  await request('/refresh','POST',{});assert.equal((await request('/data')).body.reviewedImportIds.length,1);
  assert.equal((await request('/ai/extractions/export')).body.approvals.length,1);
  await writeFile(directory+'/snapshot.json',JSON.stringify(snapshot));
  const {stdout}=await promisify(execFile)(process.execPath,['--input-type=module','-e',`import {readEffectiveSnapshot} from ${JSON.stringify(new URL('../server/minimed/effective-snapshot.js',import.meta.url).href)};const s=await readEffectiveSnapshot();console.log(JSON.stringify({ids:s.reviewedImportIds,baseline:s.baseline.period}));`],{env:{...process.env,MINIMED_DATA_DIR:directory,MONGODB_URI:''}});
  assert.deepEqual(JSON.parse(stdout).ids,[row.id]);
  await stop();base=await start();assert.equal((await request('/data')).body.reviewedImportIds.length,1);assert.equal((await request('/ai/extractions/'+row.id)).body.status,'approved');
});
