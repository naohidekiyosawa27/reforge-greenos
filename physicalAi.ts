import {profiles,type Mode,type Move} from './engine'

export const physicalAiVersion='reforge-edge-observer-2'
export const edgePhases=['standby','travel','process'] as const
type Phase=typeof edgePhases[number]
export type EdgeScenario='nominal'|'excess-load'|'packet-loss'|'clock-offset'
export type PowerSample={seconds:number;powerKw:number|null}
export type EdgeBinding={
  runId:string;designSnapshot:string;approvedAt:string;setupId:string;setupRevision:number
}
type EdgeWindow={binding:EdgeBinding;clockUncertaintyS:number;window:'complete-cycle'|'partial'}
export type EdgeTrace={
  machineId:string;mode:Mode;source:'synthetic'|'recorded';sampleIntervalS:number;samples:PowerSample[];job?:EdgeWindow
}
export type EdgeSpan= {startS:number;endS:number;powerKw:number;phase:Phase;operationId:string|number;eventId?:number}
type PlanSpan=EdgeSpan&{energyBeforeKWh:number}
type PowerBand={phase:Phase;minKw:number;maxKw:number;samples:number}
export type EdgeFinding={kind:'signal-gap'|'above-reference'|'below-reference';startS:number;endS:number;peakDeltaKw:number|null;
  operationId?:string|number;eventId?:number}

export const edgeCsvHeader='machine_id,source,process,sample_interval_s,t_s,power_kw,quality'
const maxRows=20_000
export const maxEdgeCsvBytes=2_000_000
const epsilon=1e-8
const machineId=(mode:Mode)=>'demo-'+mode.toLowerCase()

export function createEdgePlan(jobId:string,mode:Mode,moves:Move[]){
  const profile=profiles[mode]
  return compilePlan(jobId,mode,machineId(mode),moves.map(move=>({
    startS:move.t0,endS:move.t1,powerKw:move.work?profile.active:profile.idle,
    phase:move.work?'process':'travel',operationId:move.id,
  })))
}
export type EdgePlan={jobId:string;mode:Mode;machineId:string;spans:PlanSpan[];durationS:number;energyKWh:number;binding:EdgeBinding|null}
export function compilePlan(jobId:string,mode:Mode,machineId:string,input:EdgeSpan[],binding:EdgeBinding|null=null):EdgePlan{
  let energyKWh=0,time=0
  const spans=input.map(span=>{
    if(![span.startS,span.endS,span.powerKw].every(Number.isFinite)||span.powerKw<0||
       span.endS<=span.startS||Math.abs(span.startS-time)>epsilon)throw Error('The replay has a gap or invalid power.')
    time=span.endS
    const energyBeforeKWh=energyKWh
    energyKWh+=span.powerKw*(span.endS-span.startS)/3600
    return {...span,energyBeforeKWh}
  })
  return {jobId,mode,machineId,spans,durationS:time,energyKWh,binding}
}

function spanAt(plan:EdgePlan,seconds:number):PlanSpan|null{
  let low=0,high=plan.spans.length
  while(low<high){
    const mid=Math.floor((low+high)/2)
    if(plan.spans[mid].endS>seconds)high=mid
    else low=mid+1
  }
  const span=plan.spans[low]
  return span&&seconds>=span.startS?span:null
}

function energyAt(plan:EdgePlan,seconds:number){
  if(seconds>=plan.durationS)return plan.energyKWh
  const span=spanAt(plan,seconds)
  return span?span.energyBeforeKWh+(seconds-span.startS)*span.powerKw/3600:0
}

function random(seed:number){
  let state=seed>>>0
  return ()=>{
    state=(Math.imul(state,1664525)+1013904223)>>>0
    return state/2**32
  }
}

function powerObservation(nominal:number,draw:()=>number,noise:number){
  return Math.max(0,nominal+(draw()+draw()-1)*noise*noiseScale(nominal))
}
const noiseScale=(kw:number)=>.08+kw*.06

function fitBand(phase:Phase,samples:number[]):PowerBand{
  const ordered=[...samples].sort((a,b)=>a-b)
  return {phase,minKw:Math.max(0,ordered[Math.floor((ordered.length-1)*.025)]-.025),
    maxKw:ordered[Math.ceil((ordered.length-1)*.975)]+.025,samples:ordered.length}
}

export function fitDemoObserver(mode:Mode){
  const {idle,active}=profiles[mode]
  const seed=6150+mode.charCodeAt(0)
  const draw=random(seed)
  const levels={standby:0,travel:idle,process:active}
  const bands=edgePhases.map(phase=>fitBand(phase,Array.from({length:96},()=>powerObservation(levels[phase],draw,1.25))))
  return {version:physicalAiVersion,origin:'synthetic labeled calibration' as const,mode,machineId:machineId(mode),seed,bands}
}

export function estimateEdgeState(powerKw:number|null,bands:PowerBand[]):Phase|'unknown'{
  if(powerKw===null)return 'unknown'
  const matched=bands.filter(band=>powerKw>=band.minKw&&powerKw<=band.maxKw)
  return matched.length===1?matched[0].phase:'unknown'
}

export function simulateEdgeTrace(plan:EdgePlan,scenario:EdgeScenario,seed=9301):EdgeTrace{
  const draw=random(seed)
  const sampleIntervalS=Math.max(.5,Math.ceil(plan.durationS/9998))
  const sampleCount=Math.ceil(plan.durationS/sampleIntervalS)
  const longest=plan.binding?plan.spans.reduce<PlanSpan|undefined>((best,item)=>
    !best||item.endS-item.startS>best.endS-best.startS?item:best,undefined):undefined
  const start=longest?Math.ceil((longest.startS+(longest.endS-longest.startS)*.3)/sampleIntervalS)*sampleIntervalS:
    Math.floor(sampleCount*.4)*sampleIntervalS
  const disturbanceEnd=longest?Math.min(longest.endS,start+sampleIntervalS*7):start+sampleIntervalS*7
  const excessKw=profiles[plan.mode].active*.35
  const samples:PowerSample[]=[]
  for(let i=0;i<=sampleCount;i++){
    const seconds=Math.min(i*sampleIntervalS,plan.durationS)
    const disturbed=i>0&&i<sampleCount&&seconds>=start&&seconds<disturbanceEnd
    if(disturbed&&scenario==='packet-loss')continue
    const nominal=spanAt(plan,scenario==='clock-offset'?Math.max(0,seconds-.28):seconds)?.powerKw??0
    const powerKw=powerObservation(nominal,draw,.8)+(disturbed&&scenario==='excess-load'?excessKw:0)
    samples.push({seconds,powerKw:Number(powerKw.toFixed(4))})
  }
  const job=plan.binding?{binding:plan.binding,clockUncertaintyS:scenario==='clock-offset'?.35:0,window:'complete-cycle' as const}:undefined
  return {machineId:plan.machineId,mode:plan.mode,source:'synthetic',sampleIntervalS,samples,job}
}

function numeric(cell:string){
  return /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(cell)?Number(cell):NaN
}

export function parseEdgeCsv(input:string):EdgeTrace{
  if(input.length>maxEdgeCsvBytes)throw Error('Telemetry file is too large.')
  const [header,...rows]=input.replace(/^\uFEFF/,'').trim().split(/\r?\n/)
  if(header!==edgeCsvHeader)throw Error('Unexpected CSV header. Use the telemetry CSV template.')
  if(rows.length<2||rows.length>maxRows)throw Error('Telemetry requires 2 to 20,000 samples.')
  const [machine,source,mode,cadence]=rows[0].split(',').map(cell=>cell.trim())
  const sampleIntervalS=numeric(cadence??'')
  if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(machine)||!(source==='synthetic'||source==='recorded')||
     !Object.hasOwn(profiles,mode)||!(sampleIntervalS>=.01&&sampleIntervalS<=60))
    throw Error('Invalid machine ID, source, process or sample interval.')
  let previous=-Infinity
  const samples=rows.map((row,i)=>{
    const cells=row.split(',').map(cell=>cell.trim())
    const [id,origin,process,step,time,power,quality]=cells
    const seconds=numeric(time??'')
    const powerKw=quality==='invalid'&&power===''?null:numeric(power??'')
    if(cells.length!==7||id!==machine||origin!==source||process!==mode||numeric(step)!==sampleIntervalS||
       !Number.isFinite(seconds)||seconds<=previous||seconds>86400||
       !(quality==='ok'&&powerKw!==null&&Number.isFinite(powerKw)&&powerKw<=10000||quality==='invalid'&&powerKw===null))
      throw Error('Invalid or out-of-order telemetry row '+(i+2)+'.')
    previous=seconds
    return {seconds,powerKw}
  })
  return {machineId:machine,mode:mode as Mode,source,sampleIntervalS,samples}
}

export function edgeTraceCsv(trace:EdgeTrace){
  return [edgeCsvHeader,...trace.samples.map(sample=>[
    trace.machineId,trace.source,trace.mode,trace.sampleIntervalS,sample.seconds,sample.powerKw??'',
    sample.powerKw===null?'invalid':'ok',
  ].join(','))].join('\n')+'\n'
}

function matchingBinding(expected:EdgeBinding,provided:unknown){
  if(!provided||typeof provided!=='object')return false
  return (Object.keys(expected) as (keyof EdgeBinding)[]).every(key=>expected[key]===(provided as Partial<EdgeBinding>)[key])
}

export function edgeRecordingJson(trace:EdgeTrace){
  return JSON.stringify({schemaVersion:1,type:'reforge-edge-recording',timebase:'job-relative-seconds',...trace},null,2)
}

export function parseEdgeRecording(input:string,plan:EdgePlan):EdgeTrace{
  if(input.length>maxEdgeCsvBytes)throw Error('Telemetry file is too large.')
  let value:unknown
  try{value=JSON.parse(input.replace(/^\uFEFF/,''))}
  catch{throw Error('Invalid telemetry JSON.')}
  if(!value||typeof value!=='object')throw Error('Invalid telemetry JSON.')
  const record=value as Partial<EdgeTrace>&{schemaVersion?:number;type?:string;timebase?:string}
  if(!plan.binding||record.schemaVersion!==1||record.type!=='reforge-edge-recording'||record.timebase!=='job-relative-seconds'||
     record.machineId!==plan.machineId||record.mode!==plan.mode||!matchingBinding(plan.binding,record.job?.binding))
    throw Error('Recording does not match this job, design or setup revision.')
  const {source,job,sampleIntervalS,samples}=record
  if((source!=='recorded'&&source!=='synthetic')||!job||
    (job.window!=='complete-cycle'&&job.window!=='partial')||
    !Number.isFinite(job.clockUncertaintyS)||job.clockUncertaintyS<0||job.clockUncertaintyS>2||
    typeof sampleIntervalS!=='number'||sampleIntervalS<.01||sampleIntervalS>60||!Number.isFinite(sampleIntervalS)||
    !Array.isArray(samples)||samples.length<2||samples.length>maxRows)
    throw Error('Invalid telemetry samples or clock metadata.')
  let previous=-Infinity
  const clean=samples.map(sample=>{
    if(!sample||!Number.isFinite(sample.seconds)||sample.seconds<=previous||sample.seconds<0||sample.seconds>86400||
      (sample.powerKw!==null&&(!Number.isFinite(sample.powerKw)||sample.powerKw<0||sample.powerKw>10000)))
      throw Error('Invalid telemetry samples or clock metadata.')
    previous=sample.seconds
    return {seconds:sample.seconds,powerKw:sample.powerKw}
  })
  if(job.window==='complete-cycle'&&clean[0].seconds!==0)throw Error('A complete cycle must begin at zero seconds.')
  return {machineId:plan.machineId,mode:plan.mode,source,sampleIntervalS,samples:clean,
    job:{binding:plan.binding,window:job.window,clockUncertaintyS:job.clockUncertaintyS}}
}

function fitResidualObserver(){
  const seed=27311,draw=random(seed)
  const residuals=Array.from({length:256},()=>Math.abs(draw()+draw()-1)*1.25).sort((a,b)=>a-b)
  return {kind:'event-residual' as const,version:physicalAiVersion,origin:'synthetic residual calibration' as const,
    seed,calibrationSamples:residuals.length,normalizedLimit:residuals[Math.floor((residuals.length-1)*.99)],
    minimumBandKw:.06,bands:[] as PowerBand[]}
}

export function inspectEdgeTrace(trace:EdgeTrace,plan:EdgePlan|null,origin?:'built-in synthetic replay'|'uploaded file'){
  const aligned=plan?.machineId===trace.machineId&&plan.mode===trace.mode&&
    (plan.binding?matchingBinding(plan.binding,trace.job?.binding):trace.source==='synthetic'&&!trace.job)?plan:null
  const model=aligned&&trace.source==='synthetic'?(aligned.binding?fitResidualObserver():
    {...fitDemoObserver(trace.mode),kind:'load-bands' as const}):null
  const bands=model?.bands??[]
  const gapLimitS=trace.sampleIntervalS*1.5+epsilon
  const clockWindowS=trace.sampleIntervalS/2+(trace.job?.clockUncertaintyS??0)
  const findings:EdgeFinding[]=[]
  let observedS=0,observedKWh=0,matchedS=0,matchedPlanKWh=0,matchedObservedKWh=0
  const points=trace.samples.map((sample,i)=>{
    const previous=trace.samples[i-1]
    const gapS=previous?sample.seconds-previous.seconds:0
    const missing=!!previous&&(gapS>gapLimitS||previous.powerKw===null||sample.powerKw===null)
    if(previous){
      if(missing){
        const last=findings.at(-1)
        if(last?.kind==='signal-gap'&&last.endS===previous.seconds)last.endS=sample.seconds
        else findings.push({kind:'signal-gap',startS:previous.seconds,endS:sample.seconds,peakDeltaKw:null})
      }
      else{
        observedS+=gapS
        observedKWh+=previous.powerKw!*gapS/3600
        if(aligned){
          const pairedS=Math.max(0,Math.min(aligned.durationS,sample.seconds)-previous.seconds)
          matchedS+=pairedS
          matchedObservedKWh+=previous.powerKw!*pairedS/3600
          matchedPlanKWh+=energyAt(aligned,sample.seconds)-energyAt(aligned,previous.seconds)
        }
      }
    }
    const span=aligned?spanAt(aligned,sample.seconds):null
    const transition=!!(aligned?.binding&&span&&
      (sample.seconds-span.startS<clockWindowS||span.endS-sample.seconds<=clockWindowS))
    const plannedPhase=span?.phase??(aligned&&!aligned.binding?'standby':null)
    const plannedKw=span?.powerKw??(aligned&&!aligned.binding?0:null)
    const band=bands.find(item=>item.phase===plannedPhase)
    const deltaKw=sample.powerKw===null||plannedKw===null?null:sample.powerKw-plannedKw
    const residualLimit=model?.kind==='event-residual'&&span&&!transition?
      Math.max(model.minimumBandKw,model.normalizedLimit*noiseScale(span.powerKw)):null
    const deviation:Exclude<EdgeFinding['kind'],'signal-gap'>|null=sample.powerKw===null?null:
      band?(sample.powerKw>band.maxKw?'above-reference':sample.powerKw<band.minKw?'below-reference':null):
      residualLimit!==null&&deltaKw!==null&&Math.abs(deltaKw)>residualLimit?(deltaKw>0?'above-reference':'below-reference'):null
    const comparison:'missing'|'unlinked'|'transition'|'outside-reference'|'aligned'=sample.powerKw===null?'missing':!aligned?'unlinked':transition?'transition':
      plannedKw===null?'outside-reference':'aligned'
    return {...sample,phase:estimateEdgeState(sample.powerKw,bands),plannedPhase,plannedKw,
      operationId:transition?null:span?.operationId??null,eventId:transition?null:span?.eventId??null,
      comparison,residualLimitKw:residualLimit,deltaKw,deviation,missingBefore:missing}
  })
  let streak:EdgeFinding|null=null,streakCount=0
  const flush=()=>{if(streak&&streakCount>=2)findings.push(streak)}
  for(const point of points){
    if(point.missingBefore||streak?.kind!==point.deviation||streak?.eventId!==(point.eventId??undefined)){
      flush()
      streak=null
      streakCount=0
    }
    if(!point.deviation)continue
    streakCount++
    if(!streak)streak={kind:point.deviation,startS:point.seconds,endS:point.seconds,peakDeltaKw:point.deltaKw,
      operationId:point.operationId??undefined,eventId:point.eventId??undefined}
    streak.endS=point.seconds
    if(Math.abs(point.deltaKw!)>Math.abs(streak.peakDeltaKw!))streak.peakDeltaKw=point.deltaKw
  }
  flush()
  const durationS=(trace.samples.at(-1)?.seconds??0)-(trace.samples[0]?.seconds??0)
  return {
    schemaVersion:1 as const,version:physicalAiVersion,reviewOnly:true as const,
    source:{machineId:trace.machineId,process:trace.mode,declaredSource:trace.source,sampleIntervalS:trace.sampleIntervalS,
      origin:origin??(aligned&&trace.source==='synthetic'?'built-in synthetic replay':'uploaded file'),
      timebase:trace.job?'job-relative-seconds':null,window:trace.job?.window??null,clockUncertaintyS:trace.job?.clockUncertaintyS??null},
    reference:aligned?{jobId:aligned.jobId,variant:'optimized',durationS:aligned.durationS,
      energyKWh:aligned.energyKWh,spans:aligned.spans,binding:aligned.binding}:null,
    model,points,findings:findings.sort((a,b)=>a.startS-b.startS),
    timing:{transitionSamples:points.filter(point=>point.comparison==='transition').length,
      declaredCycleS:aligned&&trace.job?.window==='complete-cycle'?durationS:null,
      cycleDeltaS:aligned&&trace.job?.window==='complete-cycle'?durationS-aligned.durationS:null},
    energy:{observedS,durationS,coverage:durationS>0?observedS/durationS:0,
      observedKWh:observedS>0?observedKWh:null,
      matchedS:aligned?matchedS:null,
      referenceCoverage:aligned&&aligned.durationS>0?matchedS/aligned.durationS:null,
      matchedObservedKWh:matchedS>0?matchedObservedKWh:null,
      plannedForObservedKWh:matchedS>0?matchedPlanKWh:null,
      deltaKWh:matchedS>0?matchedObservedKWh-matchedPlanKWh:null,
      method:'Left-held power between two valid samples within 1.5 nominal sample periods.'},
  }
}
