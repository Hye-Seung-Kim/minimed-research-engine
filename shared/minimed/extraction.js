import { quarterDistance, fiscalYearEnd, quarterWeeks, quarterlyHistory } from './history.js';
export const EXTRACTION_VERSION = 'filing-extraction-1';
export const EXTRACTION_FIELDS = [
  ['revenue','Net revenue','USD million',0.01,100000],
  ['pumpRevenue','Pump revenue','USD million',0,100000],
  ['consumablesRevenue','Consumables revenue','USD million',0,100000],
  ['cgmRevenue','CGM revenue','USD million',0,100000],
  ['otherRevenue','Other revenue','USD million',0,100000],
  ['nps','New pumps sold (includes renewals)','pumps',1,2000000],
  ['attachment','CGM attachment','%',0.01,100],
  ['installedBase','Reported pump users','users',1,10000000],
  ['adjustedGrossProfit','Adjusted gross profit','USD million',-100000,100000],
  ['adjustedEbitda','Adjusted EBITDA','USD million',-100000,100000],
  ['transitionCosts','Services provided by Medtronic','USD million',0,100000],
  ['extraWeekLow','Extra-week benefit (low)','percentage points',0,20],
  ['extraWeekHigh','Extra-week benefit (high)','percentage points',0,20],
  ['priorOrganicRevenue','Prior-year organic revenue','USD million',0.01,100000],
  ['organicGrowth','Organic revenue growth','%',-100,1000],
].map(([key,label,unit,min,max])=>({key,label,unit,min,max}));
const fail = (message,status=400)=>Object.assign(new Error(message),{status});
export const cleanText = (text)=>String(text).replace(/\s+/g,' ').trim();
export function periodEnd(period) {
  const m=/^Q([1-4]) FY(\d{2})$/.exec(period||'');
  if(!m)throw fail('Choose a fiscal quarter such as Q1 FY27.');
  const end=new Date(fiscalYearEnd(2000+Number(m[2]))+'T00:00:00Z');
  end.setUTCDate(end.getUTCDate()-(4-Number(m[1]))*91);
  return end.toISOString().slice(0,10);
}
export function validateExtractionTarget(input,today) {
  if(!input||typeof input!=='object'||Array.isArray(input))throw fail('An extraction request is required.');
  const period=input.period, end=periodEnd(period);
  if(end>today)throw fail('The target quarter has not ended yet.');
  if(typeof input.sourceId!=='string'||input.sourceId.length>150)throw fail('Choose a collected filing.');
  return {sourceId:input.sourceId,period,end};
}
export function blankExtraction() {
  return EXTRACTION_FIELDS.map(f=>({key:f.key,status:'not-reported',value:null,unit:f.unit,blockId:'',quote:''}));
}
export function extractionSchema() {
  return {type:'object',properties:{fields:{type:'array',items:{type:'object',properties:{
    key:{type:'string',enum:EXTRACTION_FIELDS.map(f=>f.key)},status:{type:'string',enum:['found','not-reported','ambiguous']},
    value:{type:['number','null']},unit:{type:'string',enum:[...new Set(EXTRACTION_FIELDS.map(f=>f.unit))]},
    blockId:{type:'string'},quote:{type:'string'},
  },required:['key','status','value','unit','blockId','quote'],additionalProperties:false}}},required:['fields'],additionalProperties:false};
}
// Evidence presence is a mechanical check, not proof of the metric/period interpretation.
function quoteHasValue(quote,value) {
  const matches=[...quote.matchAll(/\(?[-−]?\d[\d,]*(?:\.\d+)?\)?/g)];
  return matches.some(m=>{
    const raw=m[0]; let n=Number(raw.replace(/[(),−]/g,'').replace(/^-/,'-'))*(raw.startsWith('(')||raw.startsWith('−')?-1:1);
    if(raw.startsWith('-')&&m.index>0&&/\d/.test(quote[m.index-1]))n=Math.abs(n);
    const tail=quote.slice(m.index+raw.length).trimStart();
    const scale=/^(thousand|000s)\b/i.test(tail)?1000:/^billion\b/i.test(tail)?1000:1;
    return Math.abs(n-value)<1e-8||Math.abs(n*scale-value)<1e-8;
  });
}
export function validateExtraction(fields,document,snapshot,{period,end,promote=false}={}) {
  const errors=[], warnings=[], checks=[];
  const error=(key,message)=>errors.push({key,message});
  if(!Array.isArray(fields)||fields.length!==EXTRACTION_FIELDS.length)
    return {errors:[{key:'fields',message:'Exactly one row per supported metric is required.'}],warnings,checks,canApprove:false};
  const values={};const seen=new Set();
  for(const row of fields) {
    const spec=EXTRACTION_FIELDS.find(f=>f.key===row?.key);
    if(!spec||seen.has(row.key)){error('fields','Unknown or duplicated metric.');continue;}seen.add(row.key);
    if(row.unit!==spec.unit)error(row.key,`Unit must be ${spec.unit}.`);
    if(!['found','not-reported','ambiguous'].includes(row.status)){error(row.key,'Invalid extraction status.');continue;}
    if(typeof row.blockId!=='string'||typeof row.quote!=='string'||row.quote.length>2000){error(row.key,'Invalid source citation.');continue;}
    if(row.status!=='found') {
      if(row.value!==null)error(row.key,'Unresolved values must be null.');
      warnings.push({key:row.key,message:`${spec.label}: ${row.status}.`});continue;
    }
    if(typeof row.value!=='number'||!Number.isFinite(row.value)||row.value<spec.min||row.value>spec.max){error(row.key,`Value must be ${spec.min}–${spec.max}.`);continue;}
    const block=document.blocks.find(b=>b.id===row.blockId);
    if(!block||cleanText(row.quote).length<5||!cleanText(block.text).includes(cleanText(row.quote)))error(row.key,'Quote must appear in the selected source block.');
    else if(!quoteHasValue(cleanText(row.quote),row.value))error(row.key,'The quoted source does not contain this value or a supported scale conversion.');
    values[row.key]=row.value;
    const previous=snapshot.metrics.find(m=>m.period===period&&m.key===row.key);
    if(previous&&Math.abs(previous.value-row.value)>1e-6)
      warnings.push({key:row.key,message:`Existing reviewed value ${previous.value} differs from proposed ${row.value}.`});
  }
  try {if(periodEnd(period)!==end)error('period','Fiscal period and end date disagree.');}catch{error('period','Invalid fiscal quarter.');}
  if(document.publishedAt<end)error('period','The source predates the quarter end.');
  const required=['revenue','pumpRevenue','consumablesRevenue','cgmRevenue','otherRevenue','nps','attachment'];
  for(const key of required)if(values[key]===undefined)error(key,'Required for a reviewed operating-history row.');
  const parts=['pumpRevenue','consumablesRevenue','cgmRevenue','otherRevenue'];
  if(parts.every(k=>values[k]!==undefined)&&values.revenue!==undefined){
    const difference=parts.reduce((s,k)=>s+values[k],0)-values.revenue;
    checks.push({name:'Product revenue reconciliation',status:Math.abs(difference)<=2?'pass':'fail',detail:`Products minus total: ${difference.toFixed(2)} USD million (rounding tolerance 2m).`});
    if(Math.abs(difference)>2)error('revenue','Product revenues do not reconcile to total revenue.');
  }
  const sec=quarterlyHistory({...snapshot,panel:[]}).find(r=>r.end===end&&r.method!=='Reviewed earnings release');
  if(sec&&values.revenue!==undefined){
    const ok=Math.abs(sec.revenue-values.revenue)<=1;
    checks.push({name:'SEC revenue cross-check',status:ok?'pass':'fail',detail:`SEC ${sec.revenue} vs extracted ${values.revenue} USD million.`});
    if(!ok)error('revenue','Revenue differs from the SEC fact by more than 1m.');
  }else warnings.push({key:'revenue',message:'No independent SEC quarterly fact is available. A reviewer must check the source and period.'});
  const distance=quarterDistance(snapshot.baseline.period,period);
  if(!promote&&distance===0)for(const key of Object.keys(values)){
    const existing=snapshot.baseline[key];const proposed=key==='attachment'||key==='organicGrowth'||key.startsWith('extraWeek')?values[key]/100:values[key];
    if(existing===undefined||existing===null||Math.abs(existing-proposed)>1e-6)error(key,'A current-baseline correction needs explicit baseline approval.');
  }
  if(promote){
    if(distance===null||distance<0)error('period','A historical quarter cannot replace the current baseline.');
    for(const key of ['installedBase','adjustedGrossProfit','adjustedEbitda','transitionCosts'])if(values[key]===undefined)error(key,'Required to approve a forecast baseline.');
    if(quarterWeeks(period)>13)for(const key of ['extraWeekLow','extraWeekHigh','priorOrganicRevenue'])if(values[key]===undefined)error(key,'Required to normalize a 14-week baseline.');
  }
  if(values.extraWeekLow!==undefined||values.extraWeekHigh!==undefined){
    if(values.extraWeekLow===undefined||values.extraWeekHigh===undefined||values.extraWeekLow>values.extraWeekHigh)error('extraWeekLow','Both extra-week bounds are required in increasing order.');
    if(values.priorOrganicRevenue===undefined)error('priorOrganicRevenue','Extra-week normalization needs prior-year organic revenue.');
  }
  warnings.push({key:'review',message:'Citation and arithmetic checks cannot establish the correct period, geography, GAAP/adjusted basis or column. Review the full source before approval.'});
  return {errors,warnings,checks,canApprove:errors.length===0,values};
}
