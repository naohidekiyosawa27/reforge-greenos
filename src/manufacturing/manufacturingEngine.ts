import bundled from '../../design-fixtures/expected.json'
import complex from '../../design-fixtures/expected-complex.json'
import type {ApprovedSnapshot,Box,DesignHandoff,Process,Vec3} from '../design/designContracts'
import type {Geometry,RecipeFeature} from '../cnc/cncGeometry'
import {machineProfiles} from '../cnc/cncCatalog'
import {simulateCnc,validOrder,type CncResults,type CncSegment} from '../cnc/cncEngine'
import {cantilever,clampRatingStatus,frictionCheck,locatingRank,specificEnergyKWh,type Contact} from '../setup/setupMath'

export const manufacturingVersion='greenos-manufacturing-review-1'
type Origin='simulated'|'calculated'|'estimated'|'unavailable'
type Status='pass'|'fail'|'unknown'
type EventKind='rapid'|'cut'|'plunge'|'retract'|'tool-change'|'dwell'|'pierce'|'weld'|'probe'
export type JobEvent={id:number;operationId:string;kind:EventKind;t0_s:number;t1_s:number;poseStart:Vec3;poseEnd:Vec3;
  toolId:string|null;spindleState:'on'|'off'|'unknown';gasState:'on'|'off'|'unavailable';processState:'active'|'inactive';
  gasFlowNm3H:number|null;powerKw:number|null;removedMm3:number}
type Gate={id:string;status:Status;reason:string;evidenceIds:string[];reviewer:string|null}
type Metric={value:number|null;unit:string;origin:Origin;uncertainty:null;sourceId:string;modelVersion:string;assumptions:string[];validityDomain:string}
type JobOperation={id:string;featureIds:string[];requirementIds:string[];toolId:string|null;setupId:string;
  predecessors:string[];strategy:string;ruleId:string;stockBeforeMm3:number;stockAfterMm3:number}
export type SetupOptions={scenario:'clearance'|'interference';friction:number|null;acceptedParts:number|null}
const cases=[...bundled.fixtures,...complex.fixtures]
const supportedCases=['DI-01','DI-12']
const ruleVersion='CAPP-3AXIS-2P5D-1'
const demoMachine=machineProfiles[0]
const metric=(value:number|null,unit:string,sourceId:string,origin:Origin,assumptions:string[]=[],validityDomain='Source-bound, synthetic 3-axis replay'):Metric=>
  ({value,unit,sourceId,origin:value===null?'unavailable':origin,modelVersion:manufacturingVersion,uncertainty:null,assumptions,validityDomain})
const gate=(id:string,status:Status,reason:string,evidenceIds:string[]=[],reviewer:string|null=null):Gate=>({id,status,reason,evidenceIds,reviewer})

export const manufacturingMemory=cases.map(entry=>({
  id:entry.id,name:entry.name,process:entry.process,shape:entry.bounds,revision:entry.cadRevision,inputHashes:entry.hashes,
  features:entry.features.map(f=>f.type),origin:'synthetic benchmark' as const,materialId:supportedCases.includes(entry.id)?'AL-DEMO':null,
  executable:false,routeStatus:supportedCases.includes(entry.id)?'source-bound review':'reference only',
  measuredEnergyKWh:null,acceptedParts:null,
}))

const dimensions=(box:Box)=>box.max.map((n,i)=>n-box.min[i]) as Vec3
export function retrieveCases(query:string,packet?:DesignHandoff|null){
  const target=packet?.stock?dimensions(packet.stock):null
  const wanted:string[]=packet?.snapshot.features.map(f=>f.type)??[]
  const process=packet?.snapshot.process
  return manufacturingMemory.filter(c=>(c.id+' '+c.name+' '+c.process).toLowerCase().includes(query.trim().toLowerCase()))
    .map(c=>{
      const span=dimensions(c.shape as Box)
      const processMatches=!process||process===c.process
      const featureDifference=new Set([...wanted,...c.features])
      const featurePenalty=[...featureDifference].filter(f=>wanted.includes(f)!==c.features.includes(f)).length
      const distance=target&&processMatches?Math.hypot(...span.map((n,i)=>(n-target[i])/Math.max(target[i],1)),featurePenalty*.15):null
      return {...c,distance,processMatches,reason:!processMatches?'PROCESS_MISMATCH':!c.materialId?'MATERIAL_OR_ROUTE_UNVERIFIED':null}
    }).sort((a,b)=>Number(!a.processMatches)-Number(!b.processMatches)||(a.distance??0)-(b.distance??0)||a.id.localeCompare(b.id))
}

function sourceRecipe(snapshot:ApprovedSnapshot){
  const entry=cases.find(c=>c.id===snapshot.sources[0]?.partNumber&&c.id===snapshot.sources[1]?.partNumber)
  if(!entry||snapshot.sourceKind!=='synthetic'||!supportedCases.includes(entry.id))return {reason:'UNSUPPORTED_GEOMETRY'} as const
  if(snapshot.process!=='cnc'||snapshot.sources.length!==2||!snapshot.stock||
    snapshot.sources.some(s=>s.revision!==entry.cadRevision||s.originalUnits!=='mm'||!(Object.values(entry.hashes) as string[]).includes(s.sha256))||
    JSON.stringify(snapshot.stock)!==JSON.stringify(entry.bounds))return {reason:'SOURCE_REVISION_OR_HASH_MISMATCH'} as const
  const approvedMatches=entry.requirements.every(e=>{
    const r=snapshot.requirements.find(r=>r.id===e.id)
    return r?.reviewState==='approved'&&r.source?.sourceId===snapshot.sources[0].id&&r.linkReview==='confirmed'&&
      r.kind===e.kind&&r.unit===e.unit&&r.nominal===e.nominal&&r.minus===e.minus&&r.plus===e.plus&&r.tolerance===e.tolerance&&
      r.modifier===null&&JSON.stringify(r.datumRefs)===JSON.stringify(e.datumRefs)&&
      JSON.stringify([...r.featureIds].sort())===JSON.stringify([...e.featureIds].sort())
  })
  if(!approvedMatches||snapshot.requirements.some(r=>r.critical&&!entry.requirements.some(e=>e.id===r.id)))
    return {reason:'REQUIREMENT_SET_CHANGED'} as const
  const [width,depth,finishedHeight]=dimensions(snapshot.stock)
  const stock={width,depth,height:finishedHeight+1,cell:1}
  const features:RecipeFeature[]=[{id:'FACE',kind:'M01',depth:1,rect:[0,0,width,depth],after:[]}]
  for(const f of entry.features){
    const imported=snapshot.features.find(s=>s.id===f.id&&s.instanceId&&s.faceIds.length)
    if(!imported)return {reason:'UNRESOLVED_SOURCE_FACE'} as const
    const center=f.centerMm
    if(f.type==='through-hole'&&f.sizeMm===8&&center)
      features.push({id:f.id,kind:'H02',depth:stock.height,point:[center[0],center[1]],after:['FACE']})
    if(f.type==='pocket'&&f.depthMm!==null&&f.faceBounds.length===1){
      const {min,max}=f.faceBounds[0]
      features.push({id:f.id,kind:'M03',depth:f.depthMm+1,rect:[min[0],min[1],max[0],max[1]],after:['FACE']})
    }
  }
  const geometry:Geometry={id:entry.id,name:entry.name,revision:snapshot.version,stock,features,status:'Implemented',
    sourceKind:'SYNTHETIC',materialId:'AL-DEMO',datum:'stock minimum corner',toleranceMm:null,fixtureRef:null,machine:'vertical-3'}
  return {geometry,finishedHeight} as const
}

type Node={id:string;after:string[];toolId:string;point?:[number,number];rect?:readonly [number,number,number,number]}
const position=(node:Node):[number,number]=>node.point??(node.rect?[node.rect[0],node.rect[1]]:[0,0])
export function beamOrders<T extends Node>(initial:T[],width=8){
  if(!validOrder(initial))throw Error('INFEASIBLE_DAG')
  if(initial.length>12||width<1||width>16||!Number.isInteger(width))throw Error('BEAM_SCOPE_LIMIT')
  type State={path:T[];pending:T[];score:number}
  let active:State[]=[{path:[],pending:initial,score:0}]
  for(let depth=0;depth<initial.length;depth++){
    active=active.flatMap(state=>{
      const visited=new Set(state.path.map(n=>n.id)),last=state.path.at(-1)
      return state.pending.filter(n=>n.after.every(id=>visited.has(id))).map(next=>{
        const [x,y]=position(next),[u,v]=last?position(last):[0,-24]
        const readyScore=Math.hypot(x-u,y-v)+(next.toolId!==last?.toolId?100:0)
        return {path:[...state.path,next],pending:state.pending.filter(n=>n!==next),score:state.score+readyScore}
      })
    }).sort((a,b)=>a.score-b.score).slice(0,width)
  }
  return [initial,...active.map(s=>s.path).filter(path=>path.some((op,i)=>op.id!==initial[i].id))]
}

type Run=CncResults['baseline']
function cncEvent(segment:CncSegment):JobEvent{
  const active=segment.cutting_engagement!==null
  const kind:EventKind=segment.phase?'tool-change':segment.motion_type==='dwell'?'dwell':
    segment.motion_type==='rapid'||segment.motion_type==='retract'||segment.motion_type==='plunge'?segment.motion_type:'cut'
  return {id:segment.segment_id,operationId:segment.operation_id,kind,t0_s:segment.startS,t1_s:segment.endS,
    poseStart:segment.start_position,poseEnd:segment.end_position,toolId:segment.tool_id,spindleState:segment.phase?'off':segment.spindle_speed_rpm?'on':'unknown',
    gasState:'off',gasFlowNm3H:0,processState:active?'active':'inactive',powerKw:segment.modeled_total_power_kw,removedMm3:segment.removed_volume_mm3}
}
export function sumJobEvents(events:JobEvent[]){
  let duration=0,kwh=0,gasNm3=0,removed=0,intact=true,gapFree=true
  for(const event of events){
    const dt=event.t1_s-event.t0_s
    if(dt<0||!Number.isFinite(dt)||Math.abs(event.t0_s-duration)>1e-7)gapFree=false
    duration=event.t1_s
    if(event.powerKw===null)intact=false
    else kwh+=event.powerKw*dt/3600
    if(event.gasState==='on'&&event.gasFlowNm3H!==null)gasNm3+=event.gasFlowNm3H*dt/3600
    removed+=event.removedMm3
  }
  return {duration,kwh:intact?kwh:null,gasNm3,removed,gapFree}
}

function setupFor(stock:NonNullable<Geometry['stock']>,options:SetupOptions){
  const {width:w,depth:d,height:h}=stock
  const contacts:Contact[]=[
    {pointLocalMm:[w*.2,d*.2,0],normalLocal:[0,0,1]},{pointLocalMm:[w*.8,d*.2,0],normalLocal:[0,0,1]},
    {pointLocalMm:[w*.5,d*.8,0],normalLocal:[0,0,1]},{pointLocalMm:[0,d*.2,h*.5],normalLocal:[1,0,0]},
    {pointLocalMm:[0,d*.8,h*.5],normalLocal:[1,0,0]},{pointLocalMm:[w*.5,0,h*.5],normalLocal:[0,1,0]},
  ]
  const fixtures:Box[]=options.scenario==='interference'?
    [{min:[12,10,0],max:[28,24,h+4]}]:[{min:[w*.4,d+40,0],max:[w*.6,d+48,7]}]
  const rank=locatingRank(contacts,w)
  const normalN=600,lateralN=120,loadMomentNm=lateralN*h/1000,restoringMomentNm=normalN*d/2/1000
  const friction=frictionCheck(normalN,options.friction,lateralN)
  const clamp=clampRatingStatus(normalN,1000)
  const strip=cantilever({bMm:30,hMm:5,forceN:100,lengthMm:60,modulusMPa:210000})
  return {id:'LOCAL-321-'+options.scenario,contacts,fixtures,rank,clamp,friction,normalN,lateralN,loadMomentNm,restoringMomentNm,
    momentStatus:loadMomentNm<restoringMomentNm?'pass' as const:'fail' as const,referenceStrip:strip,setupEnergyKWh:null}
}
type SetupEvidence=ReturnType<typeof setupFor>

function makeRun(run:Run,id:string,snapshot:ApprovedSnapshot,setup:SetupEvidence){
  const events=run.segments.map(cncEvent),summary=sumJobEvents(events)
  let remaining=run.grid.width*run.grid.depth*run.grid.height
  const operations:JobOperation[]=run.order.map(op=>{
    const featureId=op.id==='FACE'?'F-A':op.id
    const featureIds=snapshot.features.some(f=>f.id===featureId)?[featureId]:[]
    const before=remaining
    remaining-=events.filter(e=>e.operationId===op.id).reduce((sum,e)=>sum+e.removedMm3,0)
    return {id:op.id,featureIds,requirementIds:snapshot.requirements.filter(r=>r.featureIds.some(f=>featureIds.includes(f))).map(r=>r.id),
      toolId:op.toolId,setupId:setup.id,predecessors:op.after,strategy:'2.5D stop-to-stop',ruleId:ruleVersion+'/'+op.kind,
      stockBeforeMm3:before,stockAfterMm3:Math.max(0,remaining)}
  })
  return {id,events,summary,operations,flaggedEventIds:run.segments.filter(s=>s.collision_check_status!=='unverified').map(s=>s.segment_id)}
}

export function runManufacturingJob(packet:DesignHandoff,options:SetupOptions){
  const {snapshot,plan}=packet
  const checks=[gate('DESIGN_REVISION',snapshot.id===plan.snapshotId?'pass':'fail','Approved drawing snapshot must match the plan.',[snapshot.id],snapshot.reviewer)]
  const recipe=sourceRecipe(snapshot)
  if(checks[0].status==='fail'||!recipe.geometry)
    return {result:null,reasons:[...(checks[0].status==='fail'?['STALE_APPROVAL']:[]),...('reason' in recipe?[recipe.reason]:[])],checks}
  const setup=setupFor(recipe.geometry.stock!,options)
  const result=simulateCnc({machine:demoMachine,job:recipe.geometry.name,strategy:'Zig-zag',endMill:'T06',cuttingSpeed:145,
    chipLoad:.04,specificForce:1500,efficiency:.82,stepping:.38,setup:{id:setup.id,revision:snapshot.version,
      setupEnergyKWh:null,fixtures:setup.fixtures}}, {geometry:recipe.geometry,orders:beamOrders})
  const baseline=makeRun(result.baseline,'baseline',snapshot,setup),candidate=makeRun(result.optimized,'candidate',snapshot,setup)
  const equal=result.baseline.finalHeights.every((z,i)=>Math.abs(z-result.optimized.finalHeights[i])<=1e-5)
  const matchEvents=[baseline,candidate].every((run,i)=>{
    const sim=i?result.optimized:result.baseline
    return run.summary.gapFree&&Math.abs(run.summary.duration-sim.time)<1e-8&&Math.abs(run.summary.removed-sim.removedMm3)<1e-7&&
      run.summary.kwh!==null&&sim.energyKWh!==null&&Math.abs(run.summary.kwh-sim.energyKWh)<1e-8
  })
  checks.push(gate('LOCATING_RANK',setup.rank===6?'pass':'fail','Six independent 3-2-1 constraints for the idealized stock.',[setup.id]),
    gate('FRICTION',setup.friction.status,'Synthetic normal load and lateral demand. Unknown without a friction coefficient.',[setup.id]),
    gate('CLAMP_RATING',setup.clamp,'Illustrative total normal load compared with the assumed rating.',[setup.id]),
    gate('MOMENT_PROXY',setup.momentStatus,'Overturning demand compared with the idealized support couple.',[setup.id]),
    gate('MOTION_ENVELOPE',candidate.flaggedEventIds.length?'fail':'pass','Modeled fixture AABB, travel span and stock-rapid checks only.',candidate.flaggedEventIds.map(String)),
    gate('EQUAL_STOCK',equal?'pass':'fail','Final Z-maps are equal at the stated grid resolution. Drawing tolerances still require inspection.'),
    gate('EVENT_RECONCILIATION',matchEvents?'pass':'fail','Reported time, electricity and removed volume reconcile with the CNC event replay.'),
    gate('QUALITY','unknown','No dimensional inspection or accepted-part measurements are supplied.'),
    gate('CONTROLLER','unknown','Controller, OEM limits and machine coordinate transform are unverified.'))
  const metrics=[baseline,candidate].map(r=>({id:r.id,cycle:metric(r.summary.duration,'s',r.id,'simulated',['Symmetric per-segment acceleration']),
    energy:metric(r.summary.kwh,'kWh',r.id,'estimated',['Synthetic idle and auxiliary draw, cutting work and efficiency']),
    removed:metric(r.summary.removed,'mm³',r.id,'simulated',['1 mm Z-map; no dimensional conformance claim']),
    specific:metric(specificEnergyKWh(r.summary.kwh,options.acceptedParts),'kWh/accepted part',r.id,'calculated',['Optional scenario denominator for one attempted part'])}))
  return {result,checks,reasons:result.rejectedAlternatives.flatMap(a=>a.reasons),
    job:{schemaVersion:1 as const,modelVersion:manufacturingVersion,id:snapshot.projectId,revision:snapshot.version,
      inputHashes:snapshot.sources.map(s=>s.sha256),units:{length:'mm',time:'s',energy:'kWh',force:'N'},
      machineProfileId:demoMachine.machine_id,requirements:snapshot.requirements,features:snapshot.features,initialStock:recipe.geometry.stock,
      setups:[setup],baselinePlanId:baseline.id,candidatePlanIds:[candidate.id],approvalState:'review-only' as const,productionExport:false,
      audit:{approvedDesign:snapshot.id,reviewer:snapshot.reviewer,approvedAt:snapshot.approvedAt,rules:ruleVersion,inputs:options},
      checks,metrics,baseline,candidate,rejectedAlternatives:result.rejectedAlternatives}}
}
export type ManufacturingResult=ReturnType<typeof runManufacturingJob>

export function laserGas(flowNm3H:number,seconds:number,gasOn:boolean){
  return [flowNm3H,seconds].every(n=>Number.isFinite(n)&&n>=0)?gasOn?flowNm3H*seconds/3600:0:null
}
export function weldHeat(voltage:number,current:number,efficiency:number,speed:number){
  return [voltage,current,efficiency,speed].every(n=>Number.isFinite(n)&&n>0)&&efficiency<=1?efficiency*voltage*current/speed:null
}
export function weldGasLiters(flowLMin:number,seconds:number){
  return [flowLMin,seconds].every(n=>Number.isFinite(n)&&n>=0)?flowLMin*seconds/60:null
}
export const processScopes:Record<Process,string>={
  cnc:'CNC 3-axis uses a verified paired sample, a bounded beam and independent stock replay.',
  laser:'Laser preview keeps the inner cut before the outside edge. Rectangular fit and gas windows are synthetic.',
  weld:'Welding playback and consumables remain in Path Studio. A verified robot model and WPS are required for a machine-specific plan.',
}

export function laserPanel(){
  const stock=[160,90],blank=[132,68]
  const contours=[
    {id:'INNER',after:[],points:[[40,27,0],[65,27,0],[65,43,0],[40,43,0],[40,27,0]] as Vec3[]},
    {id:'OUTER',after:['INNER'],points:[[14,11,0],[146,11,0],[146,79,0],[14,79,0],[14,11,0]] as Vec3[]},
  ]
  const events:JobEvent[]=[]
  let time=0,point:Vec3=[0,0,0]
  const append=(id:string,kind:EventKind,next:Vec3,seconds:number,gasOn:boolean)=>{
    events.push({id:events.length+1,operationId:id,kind,t0_s:time,t1_s:time+seconds,poseStart:point,poseEnd:next,
      toolId:null,spindleState:'off',gasState:gasOn?'on':'off',processState:gasOn?'active':'inactive',
      gasFlowNm3H:gasOn?30:0,powerKw:null,removedMm3:0})
    time+=seconds;point=next
  }
  const distance=(a:Vec3,b:Vec3)=>Math.hypot(b[0]-a[0],b[1]-a[1])
  for(const contour of contours){
    append(contour.id,'rapid',contour.points[0],distance(point,contour.points[0])/120,false)
    append(contour.id,'pierce',point,.4,true)
    for(const next of contour.points.slice(1))append(contour.id,'cut',next,distance(point,next)/30,true)
  }
  return {stock,blank,contours,events,gas:sumJobEvents(events).gasNm3,utilization:blank[0]*blank[1]/(stock[0]*stock[1])}
}
