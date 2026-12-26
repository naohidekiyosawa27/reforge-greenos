import { route, type Mode, type Op, type P } from '../path/engine'
import { resolveFixturePreset } from './fixtureCatalog'
import { aabbGapMm, summarizeEvents, transformPoint, type Aabb } from './setupMath'
import { inspectSetupMotion } from './setupMotion'

export type SetupProcess = 'cnc' | 'laser' | 'welding'
export type Pose = { frameId: 'B'; translationMm: P; quaternionXYZW: [number, number, number, number] }
export type FixtureInstance = { instanceId: string; presetId: string; pose: Pose; enabled: boolean; parameters?: Record<string,number> }
export type Setup = {
  schemaVersion: 1; units: 'mm'; id: string; revision: number; jobId: string; process: SetupProcess
  machineProfileId: string; machineProfileRevision: number; bedDimensionsMm: P; gridMm: number
  geometryId: string; material: string; stockDimensionsMm: P; workpiecePose: Pose
  operations: Op[]; fixtures: FixtureInstance[]; inventory: Record<string, number>
  clearanceMm: number; toolRadiusMm: number; holderRadiusMm: number | null
  edgeMarginMm: number; partMarginMm: number; slatPitchMm: number; reachRadiusMm: number
  setupPowerKw: number | null; eventSeconds: { loading: number; mounting: number; alignment: number; probing: number; verification: number; clamping?:number }
}
export type ConstraintResult = { id: string; status: 'pass'|'fail'|'unknown'|'na'; scope: string; method: string; reason: string; value: number|null; threshold: number|null; unit: string; evidence: 'synthetic'|'unknown' }
export type SetupEvent = { id: string; type: string; startS: number; endS: number; durationS: number; operators: number; blocksMachine: boolean; machinePowerKw: number|null; evidence: 'assumed'; notes: string }
export const setupWatermark = 'PLANNING DEMO - ENGINEER REVIEW REQUIRED'
export function makePose(x=0,y=0,z=0,yawDeg=0): Pose {
  const half = yawDeg * Math.PI / 360
  return {frameId:'B', translationMm:[x,y,z], quaternionXYZW:[0,0,Math.sin(half),Math.cos(half)]}
}

function rectangle(id:number,x:number,y:number,w:number,h:number,z:number): Op {
  return {id, points:[[x,y,z],[x+w,y,z],[x+w,y+h,z],[x,y+h,z],[x,y,z]]}
}
function laserLayout(compact:boolean,margin:number,gap:number): Op[] {
  return Array.from({length:6}, (_,i) => rectangle(i+1,margin+i%3*(compact?43+gap:110),
    margin+Math.floor(i/3)*(compact?39+gap:125),43,39,3))
}
export const setupModes:Record<SetupProcess,Mode>={cnc:'Milling',laser:'Laser',welding:'Welding'}
export const geometryChoices={
  cnc:[['demo-cnc-r1','160 × 100 mm panel','160 × 100 mm パネル'],['demo-cnc-pockets-r1','200 × 125 mm dual-pocket plate','200 × 125 mm ２ポケットプレート']],
  laser:[['demo-laser-r1','Six rectangular profiles','長方形部品６個'],['demo-laser-mixed-r1','Six mixed-width profiles','幅の異なる長方形部品６個']],
  welding:[['demo-welding-r1','Rectangular four-seam frame','４シーム長方形フレーム'],['demo-welding-frame-r1','Six-seam braced frame','６シーム補強フレーム']],
} as const
export function createDemoSetup(process:SetupProcess,geometryId:string=geometryChoices[process][0][0]):Setup {
  const laser = process==='laser', weld = process==='welding'
  const alternate=geometryId===geometryChoices[process][1][0]
  const stockDimensionsMm:P = laser?[300,200,3]:weld?[300,180,20]:alternate?[200,125,12]:[160,100,12]
  const bedDimensionsMm:P = laser||weld?[600,400,240]:[300,200,120]
  const workpiecePose = laser?makePose(150,100,29):weld?makePose(150,100):makePose(75,50)
  const corners:P[] = [[0,0,20],[300,0,20],[300,180,20],[0,180,20]]
  const operations:Op[] = laser?laserLayout(false,5,4):weld?
    corners.map((p,i)=>({id:i+1,points:[p,[...corners[(i+1)%4]]] })):
    [rectangle(1,20,20,55,45,10), ...[95,130].map((x,i):Op=>({id:i+2,points:[[x,65,12],[x,65,3]]}))]
  if(alternate){
    if(laser) operations.splice(0,6,...operations.map((op,i)=>rectangle(op.id,op.points[0][0],op.points[0][1],32+i*3,27+i*2,3)))
    else if(weld) operations.push({id:5,points:[[100,0,20],[100,180,20]]},{id:6,points:[[200,0,20],[200,180,20]]})
    else operations.push(rectangle(4,125,15,45,22,10))
  }
  const presetId = laser?'L01':weld?'W04':'C09'
  const pose = laser?makePose(300,200):weld?makePose(150,100):makePose(100,75)
  const inventory:Record<string,number> = {}
  const prefix = presetId[0]
  for(let i=1;i<=(laser?10:20);i++) inventory[prefix+String(i).padStart(2,'0')]=1
  return {schemaVersion:1,units:'mm',id:'DEMO-'+process,revision:1,jobId:'planning-'+process,process,
    machineProfileId:'generic-'+process,machineProfileRevision:1,bedDimensionsMm,gridMm:weld?50:25,
    geometryId,material:laser?'Synthetic mild steel sheet':weld?'Synthetic steel frame':'Synthetic aluminum panel',
    stockDimensionsMm,workpiecePose,operations,fixtures:[{instanceId:'fixture-1',presetId,pose,enabled:true}],inventory,
    clearanceMm:3,toolRadiusMm:laser?0.5:weld?6:4,holderRadiusMm:null,edgeMarginMm:5,partMarginMm:4,
    slatPitchMm:40,reachRadiusMm:1000,setupPowerKw:2,eventSeconds:{loading:90,mounting:60,alignment:45,probing:45,verification:60,clamping:25}}
}

const EPS = 1e-7
const finite = (v:unknown):v is number => typeof v==='number' && Number.isFinite(v)
const positive = (v:unknown) => finite(v) && v>0
const nonnegative = (v:unknown) => finite(v) && v>=0
const vector = (v:unknown,n:number) => Array.isArray(v) && v.length===n && Array.from(v).every(x=>finite(x)&&Math.abs(x)<=1e6)
function validPose(p:Pose) {
  return p?.frameId==='B' && vector(p.translationMm,3) && vector(p.quaternionXYZW,4)
    && Math.abs(Math.hypot(...p.quaternionXYZW)-1)<1e-8
}
function validate(s:Setup) {
  if (!s || s.schemaVersion!==1 || s.units!=='mm' || !['cnc','laser','welding'].includes(s.process)
    || ![s.id,s.jobId,s.machineProfileId,s.geometryId,s.material].every(v=>typeof v==='string' && v.length>0)
    || ![s.revision,s.machineProfileRevision].every(v=>Number.isSafeInteger(v) && v>0)
    || ![s.stockDimensionsMm,s.bedDimensionsMm].every(v=>vector(v,3) && v.every(positive))
    || ![s.gridMm,s.toolRadiusMm,s.slatPitchMm,s.reachRadiusMm].every(positive)
    || ![s.clearanceMm,s.edgeMarginMm,s.partMarginMm].every(nonnegative)
    || (s.holderRadiusMm!==null && !positive(s.holderRadiusMm))
    || (s.setupPowerKw!==null && !nonnegative(s.setupPowerKw))
    || !validPose(s.workpiecePose) || !s.eventSeconds
    || !(['loading','mounting','probing','alignment','verification'] as const).every(k=>nonnegative(s.eventSeconds[k]))
    || (s.eventSeconds.clamping!==undefined && !nonnegative(s.eventSeconds.clamping))
    || !s.inventory || Array.isArray(s.inventory) || typeof s.inventory!=='object'
    || !Object.values(s.inventory).every(n=>Number.isSafeInteger(n) && n>=0)
    || !Array.isArray(s.fixtures) || s.fixtures.length>100 || !s.fixtures.every(f=>f && typeof f.enabled==='boolean'
      && typeof f.instanceId==='string' && f.instanceId.length && typeof f.presetId==='string' && validPose(f.pose))
    || new Set(s.fixtures.map(f=>f.instanceId)).size!==s.fixtures.length
    || !Array.isArray(s.operations) || !s.operations.length || s.operations.length>100
    || !s.operations.every(o=>o && Number.isSafeInteger(o.id) && Array.isArray(o.points) && o.points.length>=2 && o.points.length<=128 &&
      o.points.every(p=>vector(p,3)) && o.points.some(p=>p.some((v,i)=>v!==o.points[0][i])))
    || new Set(s.operations.map(o=>o.id)).size!==s.operations.length)
    throw new Error('Invalid setup schema, units, coordinates, or process inputs')
}
export function parseSetupJSON(text:string):Setup {
  const setup:Setup=JSON.parse(text)
  validate(setup)
  for(const fixture of setup.fixtures){
    if(fixture.parameters!==undefined && (!fixture.parameters || typeof fixture.parameters!=='object' ||
      Array.isArray(fixture.parameters) || !Object.values(fixture.parameters).every(finite)))
      throw new Error('Invalid fixture parameters')
    resolveFixturePreset(fixture)
  }
  return setup
}
/** The scenario permits independent translations of laser profiles on the same blank. */
export function comparableSetups(baseline:Setup,candidate:Setup):boolean {
  if(baseline.jobId!==candidate.jobId || baseline.process!==candidate.process || baseline.geometryId!==candidate.geometryId ||
    baseline.material!==candidate.material || baseline.stockDimensionsMm.some((n,i)=>n!==candidate.stockDimensionsMm[i]) ||
    baseline.operations.length!==candidate.operations.length) return false
  const candidateById=new Map(candidate.operations.map(op=>[op.id,op]))
  return baseline.operations.every(op=>{
    const other=candidateById.get(op.id)
    if(!other || other.points.length!==op.points.length) return false
    const offset=op.points[0].map((n,i)=>baseline.process==='laser'&&i<2?other.points[0][i]-n:0)
    return op.points.every((point,i)=>point.every((n,j)=>Math.abs(other.points[i][j]-n-offset[j])<EPS))
  })
}
function bounds(points:P[]):Aabb {
  const min:P=[Infinity,Infinity,Infinity], max:P=[-Infinity,-Infinity,-Infinity]
  for(const p of points) for(let i=0;i<3;i++){min[i]=Math.min(min[i],p[i]); max[i]=Math.max(max[i],p[i])}
  return {min,max}
}
function worldBox(box:Aabb,pose:Pose) {
  const corners:P[]=[]
  for(const x of [box.min[0],box.max[0]]) for(const y of [box.min[1],box.max[1]]) for(const z of [box.min[2],box.max[2]])
    corners.push(transformPoint(pose,[x,y,z]))
  return bounds(corners)
}
function contains(outer:Aabb,inner:Aabb) {
  return outer.min.every((v,i)=>v<=inner.min[i]+EPS && outer.max[i]>=inner.max[i]-EPS)
}
function overlaps(a:Aabb,b:Aabb,axes=3) {
  return a.min.slice(0,axes).every((v,i)=>Math.min(a.max[i],b.max[i])-Math.max(v,b.min[i])>EPS)
}
function planarRectangle(op:Op) {
  if(op.points.length!==5) return false
  const b=bounds(op.points)
  return b.max[0]>b.min[0] && b.max[1]>b.min[1] && b.max[2]===b.min[2]
    && op.points[0].every((v,i)=>v===op.points[4][i])
    && new Set(op.points.slice(0,4).map(p=>p.join(','))).size===4
    && op.points.slice(1).every((p,i)=>(p[0]===op.points[i][0]) !== (p[1]===op.points[i][1]))
}
// A maximal empty axis-aligned rectangle has vertical sides on stock or profile edges.
// For each x-span, merge intersecting profile y-intervals and inspect all remaining gaps.
function largestEmptyRectangle(stock:P,parts:Aabb[]) {
  const xs=[...new Set([0,stock[0],...parts.flatMap(p=>[p.min[0],p.max[0]])])].sort((a,b)=>a-b)
  let best={x:0,y:0,width:0,height:0,areaMm2:0}
  function consider(left:number,right:number,bottom:number,top:number) {
    const width=right-left,height=top-bottom,areaMm2=width*height
    if(areaMm2>best.areaMm2) best={x:left,y:bottom,width,height,areaMm2}
  }
  for(let i=0;i<xs.length;i++) for(const right of xs.slice(i+1)){
    let y=0
    const occupied=parts.filter(p=>p.min[0]<right && p.max[0]>xs[i]).sort((a,b)=>a.min[1]-b.min[1])
    for(const p of occupied){consider(xs[i],right,y,p.min[1]); y=Math.max(y,p.max[1])}
    consider(xs[i],right,y,stock[1])
  }
  return best
}
export function setupMotionOrigin(bed:P):P {
  return [0,0,bed[2]]
}
function setupEvents(s:Setup):SetupEvent[] {
  const events:SetupEvent[]=[]
  function append(type:keyof Setup['eventSeconds'],notes:string,blocksMachine=true) {
    const startS=events.at(-1)?.endS??0, durationS=s.eventSeconds[type]??0
    events.push({id:'event-'+(events.length+1),type,startS,endS:startS+durationS,durationS,operators:1,blocksMachine,
      machinePowerKw:blocksMachine?s.setupPowerKw:0,evidence:'assumed',notes})
  }
  append('loading','Load the stock onto the table')
  for(const f of s.fixtures.filter(f=>f.enabled)) append('mounting','Install and reference '+f.instanceId)
  append('alignment','Locate workpiece datum')
  if(s.eventSeconds.clamping!==undefined) for(const f of s.fixtures) {
    if(f.enabled&&resolveFixturePreset(f)?.role==='clamp') append('clamping','Secure the stock with '+f.instanceId)
  }
  if(s.process==='cnc') append('probing','Probe workpiece datum')
  append('verification','Inspect alignment and clearances')
  return events
}
export function evaluateSetup(s:Setup) {
  validate(s)
  const constraints:ConstraintResult[]=[]
  function row(id:string,status:ConstraintResult['status'],scope:string,method:string,reason:string,value:number|null=null,threshold:number|null=null,unit='') {
    constraints.push({id,status,scope,method,reason,value,threshold,unit,evidence:status==='unknown'?'unknown':'synthetic'})
  }
  const test=(id:string,ok:boolean,scope:string,method:string,reason:string,value:number|null=null,threshold:number|null=null,unit='')=>
    row(id,ok?'pass':'fail',scope,method,reason,value,threshold,unit)
  const localStock:Aabb={min:[0,0,0],max:s.stockDimensionsMm}
  const stock=worldBox(localStock,s.workpiecePose)
  const machine:Aabb={min:[0,0,0],max:s.bedDimensionsMm}
  test('stock-travel',contains(machine,stock),'Stock corners','Machine-frame AABB','Stock must fit the generic bed and vertical travel')
  const upright=Math.abs(s.workpiecePose.quaternionXYZW[0])+Math.abs(s.workpiecePose.quaternionXYZW[1])<EPS
  test('orientation',upright,'P0 planar placement','Quaternion roll/pitch components','Only yaw about machine Z is supported')
  const operations=s.operations.map(o=>({id:o.id,points:o.points.map(p=>transformPoint(s.workpiecePose,p))}))
  test('operations-in-stock',s.operations.every(o=>contains(localStock,bounds(o.points))),'Work geometry','Local coordinate bounds','Operation centerlines must stay inside the stock volume')
  const enabled=s.fixtures.filter(f=>f.enabled)
  test('fixture-present',enabled.length>0,'Fixture selection','Enabled instances','At least one component required')
  const count=new Map<string,number>()
  const volumes=enabled.flatMap(f=>{
    const preset=resolveFixturePreset(f)
    count.set(f.presetId,(count.get(f.presetId)??0)+1)
    test('catalog-'+f.instanceId,preset?.process===s.process,'Fixture compatibility','Catalog lookup',f.presetId)
    if(!preset) return []
    const box=worldBox(preset.collisionProxy,f.pose)
    test('mount-envelope-'+f.instanceId,contains(machine,box),'Fixture bounds','World AABB',f.instanceId)
    const [x,y,z]=f.pose.translationMm
    const onGrid=[x,y].every(v=>Math.abs(v/s.gridMm-Math.round(v/s.gridMm))<EPS)
    test('mount-'+f.instanceId,onGrid && Math.abs(z)<EPS,'Generic table mount','XY grid and zero mounting elevation',f.instanceId)
    return [{instanceId:f.instanceId,presetId:f.presetId,...box}]
  })
  const contactMap=enabled.flatMap(f=>{
    const preset=resolveFixturePreset(f)
    if(!preset)return []
    const origin=f.pose.translationMm
    return preset.contacts.map(contact=>({fixtureId:f.instanceId,pointMm:transformPoint(f.pose,contact.pointLocalMm),
      normal:transformPoint(f.pose,contact.normalLocal).map((v,i)=>v-origin[i]),evidence:'synthetic' as const}))
  })
  test('inventory',[...count].every(([id,n])=>n<=(s.inventory[id]??0)),'Scenario inventory','Count by preset','Scenario quantities only')
  test('fixture-pairs',volumes.every((v,i)=>volumes.slice(i+1).every(w=>!overlaps(v,w))),'Fixture pairs','Conservative AABB','Reject intersecting fixture boxes')
  const supportMap=volumes.filter(v=>s.process==='laser' && ['L01','L02','L03','L04','L05','L08','L09','L10'].includes(v.presetId))
  const keepOutVolumes=volumes.filter(v=>!supportMap.includes(v))
  if(s.process!=='laser') test('fixture-near-stock',keepOutVolumes.some(v=>aabbGapMm(v,stock)<EPS),'Fixture placement proxy','World AABB contact or intersection','A fixture envelope must reach the workpiece; exact contact and holding forces unverified')
  const radius=s.toolRadiusMm
  let minClearanceMm:number|null=null,checkedReachableOperations=0
  const reachDistances:number[]=[]
  for(const op of operations){
    const gaps:number[]=[]
    for(let i=1;i<op.points.length;i++){
      const sweep=bounds([op.points[i-1],op.points[i]])
      for(let axis=0;axis<3;axis++){sweep.min[axis]-=radius;sweep.max[axis]+=radius}
      for(const v of keepOutVolumes) gaps.push(aabbGapMm(sweep,v))
    }
    const gap=gaps.length?gaps.reduce((a,b)=>Math.min(a,b)):null
    if(gap!==null) minClearanceMm=Math.min(minClearanceMm??Infinity,gap)
    const clear=gap===null || (gap>EPS && gap+EPS>=s.clearanceMm)
    const distance=op.points.reduce((d,p)=>Math.max(d,Math.hypot(...p)),0)
    reachDistances.push(distance)
    const reach=s.process!=='welding' || distance<=s.reachRadiusMm+EPS
    if(clear && reach && contains(machine,bounds(op.points))) checkedReachableOperations++
    row('access-'+op.id,clear?'pass':'fail','Operation '+op.id,'Continuous segment bounding boxes expanded by tool radius','Working segments vs modeled keep-outs',gap,s.clearanceMm,'mm')
  }
  if(s.process==='welding') {
    const farthest=Math.max(...reachDistances)
    test('reach',farthest<=s.reachRadiusMm,'TCP points','Spherical reach-envelope proxy','Robot base at machine origin; IK unverified',farthest,s.reachRadiusMm,'mm')
    row('robot-ik','unknown','Robot joints, links, torch orientation and WPS','No industrial robot or WPS supplied','Engineer verification required')
  }
  row('holder','unknown','Tool holder and machine-specific approach and retract','Unmodeled swept volume',s.holderRadiusMm===null?'Missing holder envelope':'Holder radius alone does not define a swept volume')
  row('forces','unknown','Contact, capacity, stock restraint and tolerances','No measured load cases','Contact normals, ratings and machine-specific safety require approval')
  let utilizationPct:number|null=null, remnant:ReturnType<typeof largestEmptyRectangle>|null=null, slatSupportCount:number|null=null
  if(s.process==='laser'){
    const parts=s.operations.map(o=>bounds(o.points)), rectangular=s.operations.every(planarRectangle)
    test('profile-shape',rectangular,'Laser profiles','Closed planar rectangle check','P0 supports rectangular profiles only')
    const marginBox:Aabb={min:[s.edgeMarginMm,s.edgeMarginMm,0],max:[s.stockDimensionsMm[0]-s.edgeMarginMm,s.stockDimensionsMm[1]-s.edgeMarginMm,s.stockDimensionsMm[2]]}
    const contained=parts.every(p=>contains(marginBox,p))
    const spaced=parts.every((a,i)=>parts.slice(i+1).every(b=>!overlaps(a,b,2) &&
      Math.hypot(...[0,1].map(k=>Math.max(0,a.min[k]-b.max[k],b.min[k]-a.max[k])))+EPS>=s.partMarginMm))
    test('edge-margin',contained,'Stock perimeter','Rectangle containment','Profiles inside edge margin',null,s.edgeMarginMm,'mm')
    test('part-margin',spaced,'Profile pairs','Rectangle separation','Check overlap and inter-part margin',null,s.partMarginMm,'mm')
    if(rectangular && spaced && contained){
      utilizationPct=parts.reduce((n,p)=>n+(p.max[0]-p.min[0])*(p.max[1]-p.min[1]),0)*100/(s.stockDimensionsMm[0]*s.stockDimensionsMm[1])
      remnant=largestEmptyRectangle(s.stockDimensionsMm,parts)
    }
    const bed=supportMap.find(v=>['L01','L02','L03'].includes(v.presetId))
    const bedFixture=enabled.find(f=>f.instanceId===bed?.instanceId)
    if(bed && bedFixture && Math.abs(bedFixture.pose.quaternionXYZW[3])>1-EPS && upright){
      const slats=resolveFixturePreset(bedFixture)!.primitiveRecipe.slice(1)
      slatSupportCount=slats.filter(slat=>{
        const centerX=bedFixture.pose.translationMm[0]+(slat.outline[0][0]+slat.outline[1][0])/2
        return centerX>=stock.min[0]-EPS && centerX<=stock.max[0]+EPS
      }).length
      const supported=stock.min[1]>=bed.min[1]-EPS && stock.max[1]<=bed.max[1]+EPS && Math.abs(stock.min[2]-bed.max[2])<EPS
      test('slat-support',supported && slatSupportCount>=2,'Pre-cut sheet support proxy','Slat centers under stock bounding box','Post-cut tipping and heat effects unverified',slatSupportCount,2,'rows')
    } else row('slat-support','unknown','Sheet support','No axis-aligned parallel slat bed','Review stock support')
    row('material-quality','unknown','Remnant grade, thickness and quality','Synthetic scenario','No traceable stock or reusable material credit')
  }
  const events=setupEvents(s), summary=summarizeEvents(events)
  const motion=route(operations,setupModes[s.process],setupMotionOrigin(s.bedDimensionsMm))
  const motionCheck=inspectSetupMotion(motion.moves,keepOutVolumes,s.toolRadiusMm+s.clearanceMm)
  test('linear-travel',motionCheck.flaggedTravel===0,'Synthetic approach, retract and transfers',
    'Continuous tip segments against expanded fixture AABB','Conservative linear travel check; full tool holder and controller motion unverified',
    motionCheck.flaggedTravel,0,'segments')
  return {constraints,events,operations,keepOutVolumes,supportMap,contactMap,remnant,metrics:{...summary,energyKWh:summary.setupEnergyKWh,
    setupCount:1,repositionCount:0,checkedOperations:operations.length,checkedReachableOperations,minClearanceMm,
    cycleTimeS:motion.time,processTimeS:motion.time-motion.air,processEnergyKWh:motion.kwh,
    maxDeflectionMm:null,utilizationPct,largestRemnantAreaMm2:remnant?.areaMm2??null,slatSupportCount,actualReuseKg:null}}
}

type Options={seed?:number;topK?:number;signal?:AbortSignal;onProgress?:(evaluated:number,total:number)=>void}
type Evaluation=ReturnType<typeof evaluateSetup>
const geometryFeasible=(e:Evaluation)=>e.constraints.every(c=>c.status!=='fail') &&
  !e.constraints.some(c=>c.id==='slat-support' && c.status==='unknown')
function score(e:Evaluation):number[] {
  return [e.metrics.setupMakespanS??Infinity,-(e.metrics.largestRemnantAreaMm2??0),-(e.metrics.minClearanceMm??0)]
}
function better(a:number[],b:number[]) {
  for(let i=0;i<a.length;i++) if(Math.abs(a[i]-b[i])>EPS) return a[i]<b[i]
  return false
}
function compactLayout(s:Setup):Op[] {
  let x=s.edgeMarginMm,y=s.edgeMarginMm,rowHeight=0
  return s.operations.map(op=>{
    const box=bounds(op.points),w=box.max[0]-box.min[0],h=box.max[1]-box.min[1]
    if(x>s.edgeMarginMm && x+w>s.stockDimensionsMm[0]-s.edgeMarginMm+EPS){
      x=s.edgeMarginMm;y+=rowHeight+s.partMarginMm;rowHeight=0
    }
    const dx=x-box.min[0],dy=y-box.min[1]
    x+=w+s.partMarginMm;rowHeight=Math.max(rowHeight,h)
    return {id:op.id,points:op.points.map(([px,py,pz]):P=>[px+dx,py+dy,pz])}
  })
}
function yawAtCenter(s:Setup,degrees:number) {
  const old=s.workpiecePose,half=degrees*Math.PI/360
  const [qx,qy,qz,qw]=old.quaternionXYZW,a=Math.sin(half),b=Math.cos(half)
  const pose:Pose={...old,quaternionXYZW:[b*qx-a*qy,b*qy+a*qx,b*qz+a*qw,b*qw-a*qz]}
  const center=s.stockDimensionsMm.map(n=>n/2) as P
  const before=transformPoint(old,center),after=transformPoint(pose,center)
  pose.translationMm=old.translationMm.map((v,i)=>v+before[i]-after[i]) as P
  return pose
}
function* search(s:Setup,opts:Options) {
  const start=performance.now(), seed=opts.seed??0
  if(!Number.isSafeInteger(seed)) throw new Error('Seed must be a finite integer')
  const baseline=evaluateSetup(s)
  const topK=opts.topK??3
  if(!Number.isSafeInteger(topK)||topK<1||topK>20) throw new Error('topK must be between 1 and 20')
  const ranked:{setup:Setup;metrics:Evaluation['metrics'];constraints:ConstraintResult[];objectives:number[]}[]=[]
  const rejectReasons:Record<string,number>={}
  let feasibleCount=0,evaluatedCount=0
  let candidate:Setup|null=null
  let incumbent=geometryFeasible(baseline)?score(baseline):null
  const angles=[0,90,180,270]
  const offsets=[[0,0],[-1,0],[1,0],[0,-1],[0,1]]
  const moving=s.fixtures.find(f=>f.enabled && (s.process!=='laser'||['L06','L07'].includes(f.presetId)))
  // A bounded neighborhood maintains reproducible latency for interactive edits.
  const slots:P[]=[]
  if(moving){
    const [x,y,z]=moving.pose.translationMm
    for(let dy=-3;dy<=3;dy++) for(let dx=-3;dx<=3;dx++) slots.push([(Math.round(x/s.gridMm)+dx)*s.gridMm,(Math.round(y/s.gridMm)+dy)*s.gridMm,z])
  } else slots.push([0,0,0])
  const layouts=s.process==='laser' && s.operations.every(planarRectangle)?[s.operations,compactLayout(s)]:[s.operations]
  const total=angles.length*offsets.length*slots.length*layouts.length
  const shift=((seed%slots.length)+slots.length)%slots.length
  for(const operations of layouts) for(const angle of angles) for(const [dx,dy] of offsets){
    const pose=yawAtCenter(s,angle)
    pose.translationMm[0]+=dx*s.gridMm;pose.translationMm[1]+=dy*s.gridMm
    for(let i=0;i<slots.length;i++){
      if(opts.signal?.aborted) throw new DOMException('Setup search cancelled','AbortError')
      const slot=slots[(i+shift)%slots.length]
      const fixtures=s.fixtures.map(f=>f===moving?{...f,pose:{...f.pose,translationMm:slot}}:f)
      const trial={...s,workpiecePose:pose,fixtures,operations}
      const assessment=evaluateSetup(trial)
      evaluatedCount++
      if(geometryFeasible(assessment)){
        feasibleCount++
        const objectives=score(assessment)
        const index=ranked.findIndex(entry=>better(objectives,entry.objectives))
        if(index>=0 || ranked.length<topK){
          ranked.splice(index<0?ranked.length:index,0,{setup:trial,metrics:assessment.metrics,constraints:assessment.constraints,objectives})
          if(ranked.length>topK) ranked.pop()
        }
        if(!incumbent || better(objectives,incumbent)){candidate=trial;incumbent=objectives}
      } else {
        for(const c of assessment.constraints.filter(c=>c.status==='fail'||c.id==='slat-support' && c.status==='unknown'))
          rejectReasons[c.id]=(rejectReasons[c.id]??0)+1
      }
      if(evaluatedCount%32===0 || evaluatedCount===total){
        opts.onProgress?.(evaluatedCount,total)
        yield
      }
    }
  }
  const named=(setup:Setup,i:number):Setup=>({...setup,id:s.id.replace(/-candidate(?:-\d+)?$/,'')+'-candidate'+(i?'-'+(i+1):''),revision:s.revision+1})
  const retained=candidate?structuredClone(named(candidate,0)):geometryFeasible(baseline)?structuredClone(s):null
  return {solver:'Bounded grid enumeration; lexicographic setup time, remnant area, clearance',seed,
    baseline:structuredClone(s),candidateSetups:structuredClone(ranked.map((entry,i)=>({...entry,setup:named(entry.setup,i)}))),
    scope:'Synthetic 2.5D geometry only',baselineSetupId:s.id,baselineRevision:s.revision,candidate:retained,
    evaluatedCount,feasibleCount,rejectedCount:evaluatedCount-feasibleCount,rejectReasons,
    runtimeMs:performance.now()-start,noImprovement:candidate===null,warnings:['Machine-specific verification required']}
}
export function optimizeSetup(setup:Setup,options:Options={}) {
  const run=search(setup,options)
  let step=run.next()
  while(!step.done) step=run.next()
  return step.value
}
export async function optimizeSetupAsync(setup:Setup,options:Options={}) {
  const run=search(structuredClone(setup),options)
  let step=run.next()
  while(!step.done){await new Promise(resolve=>setTimeout(resolve,0));step=run.next()}
  return step.value
}
export type OptimizationResult=ReturnType<typeof optimizeSetup>
export function createPathRequest(setup:Setup) {
  const e=evaluateSetup(setup)
  return structuredClone({schemaVersion:1,jobId:setup.jobId,setupId:setup.id,setupRevision:setup.revision,process:setup.process,
    machineProfileId:setup.machineProfileId,machineProfileRevision:setup.machineProfileRevision,geometryId:setup.geometryId,
    units:setup.units,frameId:'B',transform:setup.workpiecePose,stockDimensionsMm:setup.stockDimensionsMm,
    motionOrigin:setupMotionOrigin(setup.bedDimensionsMm),material:setup.material,remnant:e.remnant,actualReuseKg:null,
    toolRadiusMm:setup.toolRadiusMm,clearanceMm:setup.clearanceMm,operations:e.operations,keepOutVolumes:e.keepOutVolumes,supportMap:e.supportMap,contactMap:e.contactMap,
    setupEvents:e.events,setupEnergyKWh:e.metrics.energyKWh,energyKWh:e.metrics.energyKWh,constraints:e.constraints,
    verificationStatus:'unverified',reviewStatus:'engineer review required',watermark:setupWatermark})
}
export function createSetupSheet(baseline:Setup,current:Setup,result?:OptimizationResult|null) {
  const e=evaluateSetup(current)
  return structuredClone({schemaVersion:1,watermark:setupWatermark,generatedAt:new Date().toISOString(),
    projectId:current.jobId,setupId:current.id,revision:current.revision,process:current.process,baseline,candidate:current,
    baselineMetrics:evaluateSetup(baseline).metrics,metrics:e.metrics,diagnostics:result??null,
    datum:{description:'Stock minimum local corner; engineering right-handed XYZ, Z-up',wcs:current.workpiecePose},
    fixtures:current.fixtures,assemblySequence:e.events,keepOutVolumes:e.keepOutVolumes,supportMap:e.supportMap,contactMap:e.contactMap,remnant:e.remnant,constraints:e.constraints,
    assumptions:['Synthetic machine envelope, inventory and geometry','Serial event durations and machine input power assumed','Fixed output features and process settings'],
    limitations:['Working segment AABBs and synthetic tip-only travel; holder, fasteners and controller trajectories unverified','Contact forces, thermal response and machine-specific motion unverified','Remnant is gross geometric area before kerf and quality inspection'],
    evidence:{geometry:'synthetic',times:'assumed',power:current.setupPowerKw===null?'unknown':'assumed',fixtureRatings:'unknown'},
    alignmentChecklist:['Confirm units and datum','Verify fixture mounting and contact','Check measured clearance and approach','Verify program against this revision'],
    reviewStatus:'engineer review required',engineerSignOff:null})
}
