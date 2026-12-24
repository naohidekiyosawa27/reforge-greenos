import { supportedStrategies, tools, type CuttingTool, type MachineProfile, type Strategy } from './cncCatalog'
import { legacyGeometry,runnableGeometry,type Geometry,type RecipeFeature,type Rect,type Stock } from './cncGeometry'
import {chipMassKg, drilling, energyKWh, helixLength, helixPoint, taylorWear, type TaylorAssumptions} from './cncPhysics'
import {transformPoint,type Pose} from './setupMath'

export type XYZ=[number,number,number]
export const stock=legacyGeometry[0].stock!
export const jobs=runnableGeometry.map(g=>g.name)
export type JobName=string
type Feature=RecipeFeature&{toolId:string}
type Motion='rapid'|'cutting'|'plunge'|'retract'|'ramp'|'circular interpolation'|'helical interpolation'|'tool change'|'dwell'|'probing'|'unsupported'
export type ChangePhase='Return previous tool'|'Index magazine'|'Install tool'
export interface CncSegment {
  segment_id:number;operation_id:string;tool_id:string|null;motion_type:Motion;start_position:XYZ;end_position:XYZ
  orientation:XYZ;feed_rate_mm_min:number|null;spindle_speed_rpm:number|null;estimated_duration_s:number
  acceleration_mm_s2:number|null;length_mm:number;modeled_cut_power_kw:number;modeled_total_power_kw:number|null
  cutting_engagement:{axialMm:number;radialMm:number;nominalRemovalMm3Min:number;nominalCuttingPowerKw:number;nominalTorqueNm:number}|null
  estimated_energy_kwh:number|null;removed_volume_mm3:number;collision_check_status:'outside profile span'|'fixture envelope flagged'|'rapid into stock'|'unverified'
  startS:number;endS:number;changes:[number,number][];phase?:ChangePhase;nextTool?:string
}
export interface CncInputs {
  machine:MachineProfile;job:JobName;strategy:Strategy;endMill:'T02'|'T06';cuttingSpeed:number;chipLoad:number
  specificForce:number;efficiency:number;stepping:number
  densityKgM3?:number;taylor?:TaylorAssumptions|null
  setup?:{id:string;revision:number;setupEnergyKWh:number|null;fixtures:NonNullable<MachineProfile['fixture_envelope']>[];
    frame?:{stockPose:Pose;travelMm:XYZ}}
}
export type CncResults=ReturnType<typeof simulateCnc>

export function moveSeconds(length:number,feedMmMin:number,acceleration:number|null) {
  if(!Number.isFinite(length)||length<0)throw RangeError('Invalid move length')
  if(length===0)return 0
  if(!Number.isFinite(feedMmMin)||feedMmMin<=0||acceleration!==null&&(!Number.isFinite(acceleration)||acceleration<=0))
    throw RangeError('Invalid motion limits')
  const velocity=feedMmMin/60
  if(acceleration===null)return length/velocity
  return length<velocity*velocity/acceleration
    ?2*Math.sqrt(length/acceleration):length/velocity+velocity/acceleration
}
export function millingPhysics(speed:number,diameter:number,chipLoad:number,flutes:number,axial:number,radial:number,kc:number,rpmMax=Infinity,rpmMin=0) {
  const rpm=Math.max(rpmMin,Math.min(rpmMax,1000*speed/(Math.PI*diameter)))
  const feed=chipLoad*flutes*rpm
  const nominalRemovalMm3Min=axial*radial*feed
  const nominalCuttingPowerKw=kc*nominalRemovalMm3Min/60e6
  return {rpm,feed,axialMm:axial,radialMm:radial,nominalRemovalMm3Min,nominalCuttingPowerKw,
    nominalTorqueNm:9550*nominalCuttingPowerKw/rpm}
}
function features(recipes:RecipeFeature[],endMill:CncInputs['endMill']):Feature[] {
  const overrides:Partial<Record<RecipeFeature['kind'],string>>={M01:'T01',H02:'T12',H03:'T12',H05:'T15',M09:'T19',S02:'T07',M04:'T06'}
  return recipes.map(recipe=>({...recipe,toolId:overrides[recipe.kind]??endMill}))
}
export function countChanges<T extends {toolId:string}>(sequence:T[],initial=true) {
  return sequence.filter((f,i)=>(i>0||initial)&&f.toolId!==sequence[i-1]?.toolId).length
}
type DagNode={id:string;after:string[];toolId:string}
export function validOrder<T extends DagNode>(sequence:T[]) {
  const seen=new Set<string>()
  for(const f of sequence){
    if(seen.has(f.id)||f.after.some(id=>!seen.has(id)))return false
    seen.add(f.id)
  }
  return true
}
export function candidateOrders<T extends DagNode>(original:T[]) {
  if(!validOrder(original))throw Error('Original program has an invalid operation dependency.')
  const orders:T[][]=[original]
  if(original.length>8){
    const greedy:T[]=[], remaining=[...original]
    while(remaining.length){
      const ready=remaining.filter(f=>f.after.every(id=>greedy.some(p=>p.id===id)))
      const next=ready.find(f=>f.toolId===greedy.at(-1)?.toolId)??ready[0]
      greedy.push(next);remaining.splice(remaining.indexOf(next),1)
    }
    orders.push(greedy)
    for(let i=0;i<greedy.length;i++)for(let j=i+1;j<greedy.length;j++){
      const swapped=[...greedy]
      ;[swapped[i],swapped[j]]=[swapped[j],swapped[i]]
      if(validOrder(swapped))orders.push(swapped)
    }
    return orders
  }
  function visit(path:T[],remaining:T[]) {
    if(!remaining.length){
      if(path.some((f,i)=>f!==original[i]))orders.push(path)
      return
    }
    for(const next of remaining)
      if(next.after.every(id=>path.some(p=>p.id===id)))visit([...path,next],remaining.filter(f=>f!==next))
  }
  visit([],original)
  return orders
}
function evenRange(min:number,max:number,step:number) {
  const intervals=Math.max(1,Math.ceil((max-min)/step))
  return Array.from({length:intervals+1},(_,i)=>min+(max-min)*i/intervals)
}
function scan(region:Rect,r:number,z:number,step:number,strategy:Strategy,face:boolean):XYZ[][] {
  const inset=face?0:r
  const [x,y,right,top]=[region[0]+inset,region[1]+inset,region[2]-inset,region[3]-inset]
  if(x>right||y>top)throw Error('Selected cutter does not fit the feature.')
  if(strategy==='Raster')return scan([region[1],region[0],region[3],region[2]],r,z,step,'Zig-zag',face)
    .map(line=>line.map(([x,y,z]):XYZ=>[y,x,z]))
  if(strategy==='Concentric offset'&&!face){
    const loops:XYZ[]=[]
    for(let d=0;x+d<right-d&&y+d<top-d;d+=step){
      loops.push([x+d,y+d,z],[right-d,y+d,z],[right-d,top-d,z],[x+d,top-d,z],[x+d,y+d,z])
    }
    // Finish the inner strip along its long axis.
    const midpoint=Math.min((right-x)/2,(top-y)/2)
    if(right-x>=top-y)loops.push([x+midpoint,(y+top)/2,z],[right-midpoint,(y+top)/2,z])
    else loops.push([(x+right)/2,y+midpoint,z],[(x+right)/2,top-midpoint,z])
    return [loops]
  }
  const passes=evenRange(y,top,step)
  const edge=face?r:0
  const lines=passes.map((v,i):XYZ[]=>strategy!=='Unidirectional'&&i%2
    ?[[right+edge,v,z],[x-edge,v,z]]:[[x-edge,v,z],[right+edge,v,z]])
  if(strategy==='Contour parallel'&&!face) {
    const outline:XYZ[]=[[x,y,z],[right,y,z],[right,top,z],[x,top,z],[x,y,z]]
    return [outline,lines.flat()]
  }
  return strategy==='Unidirectional'?lines:[lines.flat()]
}
function layers(depth:number,start:number,step:number) {
  const levels:number[]=[]
  for(let remaining=start;remaining>depth;){remaining=Math.max(depth,remaining-step);levels.push(remaining)}
  return levels
}
export function blankStock(grid:Stock=stock) {
  if(![grid.width,grid.depth,grid.height,grid.cell].every(n=>Number.isFinite(n)&&n>0)||
    !Number.isInteger(grid.width/grid.cell)||!Number.isInteger(grid.depth/grid.cell))throw RangeError('Invalid stock grid')
  return new Float32Array(grid.width/grid.cell*grid.depth/grid.cell).fill(grid.height)
}
type Surface='flat'|'ball'|'cone'
/** 2.5D flat-tip swept-disc discretization; resolution and simplifications are reported. */
export function removeStock(heights:Float32Array,a:XYZ,b:XYZ,radius:number,grid:Stock=stock,surface:Surface='flat',apply=true) {
  const cell=grid.cell,columns=grid.width/cell,rows=grid.depth/cell
  const changes:[number,number][]=[]
  let volume=0
  const x0=Math.max(0,Math.floor((Math.min(a[0],b[0])-radius)/cell))
  const x1=Math.min(columns-1,Math.floor((Math.max(a[0],b[0])+radius)/cell))
  const y0=Math.max(0,Math.floor((Math.min(a[1],b[1])-radius)/cell))
  const y1=Math.min(rows-1,Math.floor((Math.max(a[1],b[1])+radius)/cell))
  const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],denom=dx*dx+dy*dy
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
    const localX=(x+.5)*cell-a[0],localY=(y+.5)*cell-a[1]
    const center=denom===0?0:(localX*dx+localY*dy)/denom
    const nearest=(localX-dx*center)**2+(localY-dy*center)**2
    if(nearest>radius**2)continue
    const spread=denom===0?Infinity:Math.sqrt((radius**2-nearest)/denom)
    const lower=Math.max(0,center-spread),upper=Math.min(1,center+spread)
    if(lower>upper)continue
    let z=a[2]+dz*(dz<0?upper:lower)
    if(surface!=='flat'){
      z=Infinity
      const samples=dz===0?1:Math.max(2,Math.ceil(Math.sqrt(denom)*(upper-lower)/(cell*.5)))
      for(let i=0;i<=samples;i++){
        const t=dz===0?Math.min(upper,Math.max(lower,center)):lower+(upper-lower)*i/samples
        const r2=(localX-dx*t)**2+(localY-dy*t)**2
        const offset=surface==='ball'?radius-Math.sqrt(Math.max(0,radius**2-r2)):Math.sqrt(r2)
        z=Math.min(z,a[2]+dz*t+offset)
      }
    }
    const index=y*columns+x, previous=heights[index],next=Math.fround(Math.max(0,z))
    if(next>=previous)continue
    if(apply)heights[index]=next
    volume+=(previous-next)*cell**2
    changes.push([index,next])
  }
  return {volume,changes}
}
const toolSurface=(tool:CuttingTool):Surface=>tool.id==='T19'?'cone':tool.shape==='ball'?'ball':'flat'
function circular(center:XYZ,radius:number) {
  // Chord error bounded by 0.08 mm, with a minimum 24 slices.
  const slices=Math.max(24,Math.ceil(Math.PI/Math.acos(Math.max(-1,1-.08/radius))))
  return Array.from({length:slices+1},(_,i)=>helixPoint(center,radius,0,i/slices*2*Math.PI))
}
function lineHitsBox(a:XYZ,b:XYZ,min:XYZ,max:XYZ,r:number,bodyAboveTipMm?:number) {
  let entry=0,exit=1
  for(let i=0;i<3;i++){
    // In the linked upright 3-axis model the cutter body extends along +Z from its tip.
    const low=min[i]-(i===2?(bodyAboveTipMm??r):r)
    const high=max[i]+(i===2&&bodyAboveTipMm!==undefined?0:r),v=b[i]-a[i]
    if(v===0){if(a[i]<low||a[i]>high)return false;continue}
    const p=(low-a[i])/v,q=(high-a[i])/v
    entry=Math.max(entry,Math.min(p,q));exit=Math.min(exit,Math.max(p,q))
    if(entry>exit)return false
  }
  return true
}

function build(order:Feature[],input:CncInputs,grid:Stock){
  const segments:CncSegment[]=[], heights=blankStock(grid), machine=input.machine
  const safeZ=grid.height+10
  const exchange:XYZ=[0,-24,safeZ]
  let position=exchange,time=0,active:CuttingTool|undefined
  function push(feature:Feature,type:Motion,end:XYZ,feed:number|null,rpm:number|null,seconds:number,
    engagement:CncSegment['cutting_engagement']=null,phase?:ChangePhase,nextTool?:string,length=0){
    const removed=engagement&&active?removeStock(heights,position,end,active.diameterMm/2,grid,toolSurface(active)):{volume:0,changes:[]}
    const chipEnergy=input.specificForce*removed.volume/3.6e9/input.efficiency
    const idle=machine.machine_idle_power_kw,auxiliary=machine.auxiliary_power_kw
    const base=energyKWh(idle===null||auxiliary===null?null:idle+auxiliary,seconds)
    const energy=base===null?null:base+chipEnergy
    const radius=active?.envelope.radiusMm??0
    const fixtures=input.setup?.fixtures??(machine.fixture_envelope?[machine.fixture_envelope]:[])
    const bodyAboveTip=input.setup?.frame?(active?.overallMm??0):undefined
    const collision=fixtures.some(fixture=>lineHitsBox(position,end,fixture.min,fixture.max,radius,bodyAboveTip))
    const rapidIntoStock=type==='rapid'&&active&&Math.min(position[2],end[2])<grid.height&&
      removeStock(heights,position,end,radius,grid,toolSurface(active),false).volume>1e-6
    segments.push({segment_id:segments.length+1,operation_id:feature.id,tool_id:active?.id??null,motion_type:type,
      start_position:position,end_position:end,orientation:[0,0,1],feed_rate_mm_min:feed,spindle_speed_rpm:rpm,
      acceleration_mm_s2:phase?null:machine.axis_acceleration_mm_s2,length_mm:length,
      modeled_cut_power_kw:input.efficiency*chipEnergy*3600/seconds,modeled_total_power_kw:energy===null?null:energy*3600/seconds,
      estimated_duration_s:seconds,cutting_engagement:engagement,estimated_energy_kwh:energy,removed_volume_mm3:removed.volume,
      collision_check_status:collision?'fixture envelope flagged':rapidIntoStock?'rapid into stock':'unverified',
      startS:time,endS:time+seconds,changes:removed.changes,phase,nextTool})
    time+=seconds;position=end
  }
  const rapid=machine.rapid_velocity_mm_min!
  const move=(feature:Feature,type:Motion,end:XYZ,feed:number,rpm:number|null,engagement:CncSegment['cutting_engagement']=null,arcLength?:number)=>{
    const distance=arcLength??Math.hypot(...end.map((n,i)=>n-position[i]))
    if(distance>1e-8)push(feature,type,end,feed,rpm,moveSeconds(distance,feed,machine.axis_acceleration_mm_s2),engagement,undefined,undefined,distance)
  }
  for(const feature of order){
    if(active?.id!==feature.toolId){
      move(feature,'retract',[position[0],position[1],safeZ],rapid,null)
      move(feature,'rapid',exchange,rapid,null)
      const next=tools.find(t=>t.id===feature.toolId)!
      const duration=machine.tool_change_duration_s!
      // These fractions describe the illustrative phases of one profile-wide ATC duration.
      const returning=!!active
      if(returning)push(feature,'tool change',position,null,null,duration*.25,null,'Return previous tool',next.id)
      active=undefined
      push(feature,'tool change',position,null,null,duration*(returning?.45:.70),null,'Index magazine',next.id)
      push(feature,'tool change',position,null,null,duration*.30,null,'Install tool',next.id)
      active=next
    }
    const {diameterMm,flutes}=active
    const face=feature.kind==='M01'
    const stepover=(face?.5:input.stepping)*diameterMm
    const ap=face?1:Math.min(2,feature.depth-1)
    const {rpm,feed,...engagement}=millingPhysics(input.cuttingSpeed,diameterMm,input.chipLoad,flutes,ap,
      stepover,input.specificForce,machine.spindle_speed_min_max_rpm[1]??Infinity,machine.spindle_speed_min_max_rpm[0]??0)
    function begin(point:XYZ){
      move(feature,'retract',[position[0],position[1],safeZ],rapid,null)
      move(feature,'rapid',[point[0],point[1],safeZ],rapid,null)
      move(feature,'rapid',[point[0],point[1],grid.height+1],rapid,rpm)
    }
    const finished=grid.height-feature.depth,top=grid.height-1
    if(feature.kind==='H02'||feature.kind==='H03'||feature.kind==='H05'){
      const point:XYZ=[...feature.point!,finished]
      begin(point)
      const boreRate=drilling(diameterMm,feature.depth-1,feed*.28/rpm,rpm).mrrMm3Min
      const borePower=input.specificForce*boreRate/60e6
      const drill={axialMm:feature.depth-1,radialMm:diameterMm,nominalRemovalMm3Min:boreRate,
        nominalCuttingPowerKw:borePower,nominalTorqueNm:9550*borePower/rpm}
      for(const z of feature.kind==='H03'?layers(finished,top,Math.max(1,diameterMm/2)):[finished]){
        move(feature,'plunge',[point[0],point[1],z],feed*.28,rpm,drill)
        if(feature.kind==='H03'&&z>finished){
          move(feature,'retract',[point[0],point[1],grid.height+1],rapid,rpm)
          push(feature,'dwell',position,null,rpm,.25)
        }
      }
    }else if(feature.kind==='H10'){
      const [x,y]=feature.point!
      const outer=feature.radius!-diameterMm/2
      const radius=Math.min(outer,diameterMm/3)
      const center:XYZ=[x,y,top], sweep=(top-finished)/2*2*Math.PI
      const first=helixPoint(center,radius,2,0)
      if(input.strategy==='Helical'){
        begin(first);move(feature,'plunge',first,feed*.25,rpm,engagement)
        const slices=Math.ceil(sweep/(Math.PI/18))
        for(let i=1;i<=slices;i++)move(feature,'helical interpolation',helixPoint(center,radius,2,sweep*i/slices),feed*.55,rpm,
          engagement,helixLength(radius,sweep/slices,(top-finished)/slices))
        // Helix creates an entry hole. Clear the rest in bounded levels rather than a full-depth wall cut.
        move(feature,'retract',[position[0],position[1],safeZ],rapid,null)
      }
      for(const z of layers(finished,top,ap)){
        const axis:XYZ=[x,y,z]
        begin(axis);move(feature,'plunge',axis,feed*.25,rpm,engagement)
        for(const r of evenRange(Math.min(outer,stepover),outer,stepover)){
          const curve=circular(axis,r), sweep=2*Math.PI/(curve.length-1)
          move(feature,'cutting',curve[0],feed,rpm,engagement)
          for(const p of curve.slice(1))move(feature,'circular interpolation',p,feed,rpm,engagement,helixLength(r,sweep,0))
        }
      }
    }else if(feature.kind==='M09'){
      const [x,y,right]=feature.rect!
      const path:XYZ[]=[[x,y,finished],[right,y,finished]]
      begin(path[0]);move(feature,'plunge',path[0],feed*.25,rpm,engagement)
      move(feature,'cutting',path[1],feed,rpm,engagement)
    }else if(feature.kind==='S02'){
      const radius=diameterMm/2
      const surface=(x:number,y:number)=>top-3+2*Math.sin(2*Math.PI*x/grid.width)*Math.cos(2*Math.PI*y/grid.depth)
      const sampleZ=(x:number,y:number)=>{
        let z=surface(x,y)
        for(let dy=-radius;dy<=radius;dy+=grid.cell)for(let dx=-radius;dx<=radius;dx+=grid.cell){
          if(dx*dx+dy*dy>radius*radius||x+dx<0||x+dx>grid.width||y+dy<0||y+dy>grid.depth)continue
          z=Math.max(z,surface(x+dx,y+dy)-(radius-Math.sqrt(radius*radius-dx*dx-dy*dy)))
        }
        return z
      }
      for(const [index,y] of evenRange(0,grid.depth,stepover).entries()){
        const xs=evenRange(0,grid.width,grid.cell)
        if(index%2)xs.reverse()
        const passes=xs.map((x):XYZ=>[x,y,sampleZ(x,y)])
        begin(passes[0]);move(feature,'plunge',passes[0],feed*.25,rpm,engagement)
        for(const point of passes.slice(1))move(feature,'cutting',point,feed,rpm,engagement)
      }
    }else{
      let previous=face?grid.height:top
      for(const z of layers(finished,previous,ap)){
        const inset=feature.kind==='M10'?(top-z)*Math.tan(5*Math.PI/180):0
        const [x,y,w,h]=feature.rect!
        const strategy=feature.kind==='M05'?'Contour parallel':input.strategy
        for(const path of scan([x+inset,y+inset,w-inset,h-inset],diameterMm/2,z,stepover,strategy,face)){
          begin(path[0])
          const end=path[1]
          if(input.strategy==='Linear ramp'&&!face&&end){
            const length=Math.hypot(end[0]-path[0][0],end[1]-path[0][1]), reach=(previous-z)/Math.tan(8*Math.PI/180)
            if(length>=reach){
              move(feature,'plunge',[path[0][0],path[0][1],previous],feed*.25,rpm,engagement)
              move(feature,'ramp',[path[0][0]+(end[0]-path[0][0])*reach/length,path[0][1]+(end[1]-path[0][1])*reach/length,z],feed*.5,rpm,engagement)
              move(feature,'cutting',path[0],feed,rpm,engagement)
            }else move(feature,'plunge',path[0],feed*.25,rpm,engagement)
          }else move(feature,'plunge',path[0],feed*.25,rpm,engagement)
          for(const point of path.slice(1))move(feature,'cutting',point,feed,rpm,engagement)
        }
        previous=z
      }
    }
    move(feature,'retract',[position[0],position[1],safeZ],rapid,null)
  }
  move(order.at(-1)!,'rapid',exchange,rapid,null)
  const points=[exchange,...segments.map(s=>s.end_position)]
  const minimum=([0,1,2] as const).map(i=>Math.min(...points.map(p=>p[i])))
  const available=machine.axis_travel_mm
  const frame=input.setup?.frame
  if(frame)for(const segment of segments){
    if([segment.start_position,segment.end_position].some(point=>
      transformPoint(frame.stockPose,point).some((v,i)=>v < -1e-7 || v > frame.travelMm[i]+1e-7)))
      segment.collision_check_status='outside profile span'
  }
  if(available)for(const segment of segments){
    if(available.some((span,i)=>Math.max(segment.start_position[i],segment.end_position[i])-minimum[i]>span))
      segment.collision_check_status='outside profile span'
  }
  const removedMm3=segments.reduce((total,s)=>total+s.removed_volume_mm3,0)
  const wear=[...new Set(order.map(f=>f.toolId))].map(toolId=>{
    const tool=tools.find(t=>t.id===toolId)!
    const cutting=segments.filter(s=>s.tool_id===toolId&&s.removed_volume_mm3>0)
    const rpm=cutting[0]?.spindle_speed_rpm??0
    // One RPM per tool in this scenario; engagement is counted only when the grid changes.
    return {toolId,estimate:taylorWear(Math.PI*tool.diameterMm*rpm/1000,cutting.reduce((s,m)=>s+m.estimated_duration_s,0),input.taylor??null)}
  })
  return {order,grid,segments,cycles:countChanges(order),time,wear,
    fixtures:input.setup?.fixtures??(machine.fixture_envelope?[machine.fixture_envelope]:[]),
    changeSeconds:segments.filter(s=>s.phase).reduce((total,s)=>total+s.estimated_duration_s,0),
    lengthMm:segments.reduce((sum,s)=>sum+s.length_mm,0),
    removedMm3,chipMassKg:chipMassKg(removedMm3,input.densityKgM3??2700),
    energyKWh:segments.some(s=>s.estimated_energy_kwh===null)?null:segments.reduce((sum,s)=>sum+s.estimated_energy_kwh!,0),
    flaggedSegments:segments.filter(s=>s.collision_check_status!=='unverified').length,
    finalHeights:heights}
}

export function simulateCnc(input:CncInputs,linked?:{geometry:Geometry;orders:(nodes:Feature[])=>Feature[][]}) {
  const m=input.machine
  if(m.machine_type!=='Vertical milling · 3-axis')throw Error('This profile is reference-only in the CNC Studio simulator.')
  if(!supportedStrategies.has(input.strategy))throw Error('This strategy is a catalogue reference.')
  const geometry=linked?.geometry??runnableGeometry.find(g=>g.name===input.job)
  if(!geometry?.stock)throw Error('This geometry has no verified generator in this simulator.')
  if(input.strategy==='Helical'&&!geometry.features.some(f=>f.kind==='H10'))throw Error('Helical entry is supported on the circular pocket preset (C03).')
  if(!Number.isFinite(m.rapid_velocity_mm_min)||m.rapid_velocity_mm_min!<=0||
    !Number.isFinite(m.tool_change_duration_s)||m.tool_change_duration_s!<=0||
    !Number.isInteger(m.tool_magazine_capacity)||Number(m.tool_magazine_capacity)<3)
    throw Error('Enter a rapid speed, positive tool-change duration and at least three magazine pockets.')
  const [minRpm,maxRpm]=m.spindle_speed_min_max_rpm
  if([minRpm,maxRpm,m.axis_acceleration_mm_s2].some(v=>v!==null&&(!Number.isFinite(v)||v<=0)) ||
    (minRpm!==null&&maxRpm!==null&&minRpm>maxRpm))throw Error('Review acceleration and spindle limits.')
  if(![input.cuttingSpeed,input.chipLoad,input.specificForce,input.efficiency,input.stepping].every(n=>Number.isFinite(n)&&n>0)||
    input.efficiency>1||input.stepping<.15||input.stepping>.5)throw Error('Inputs are outside the supported scenario range.')
  const initial=features(geometry.features,input.endMill)
  const orders=(linked?.orders(initial)??candidateOrders(initial)).sort((a,b)=>countChanges(a)-countChanges(b))
  const baseline=build(initial,input,geometry.stock)
  let selected=baseline.flaggedSegments===0?baseline:null
  const rejectedAlternatives:{order:string[];reasons:string[]}[]=[]
  if(linked&&baseline.flaggedSegments)rejectedAlternatives.push({order:initial.map(f=>f.id),reasons:['MODELED_COLLISION_OR_TRAVEL']})
  let evaluated=1,rejected=baseline.flaggedSegments?1:0
  // Verify a bounded shortlist at full stock resolution. Reject mismatched stock or flagged motion.
  for(const order of orders.slice(0,12)){
    if(order===initial)continue
    const run=build(order,input,geometry.stock)
    evaluated++
    const equal=run.finalHeights.every((z,i)=>Math.abs(z-baseline.finalHeights[i])<=1e-5)
    if(!equal||run.flaggedSegments){
      rejected++
      if(linked)rejectedAlternatives.push({order:order.map(f=>f.id),reasons:[
        ...(!equal?['FINAL_STOCK_CHANGED']:[]),...(run.flaggedSegments?['MODELED_COLLISION_OR_TRAVEL']:[])]})
      continue
    }
    if(!selected||run.cycles<selected.cycles||run.cycles===selected.cycles&&run.time<selected.time)selected=run
  }
  return {baseline,optimized:selected??baseline,evaluated,rejected,rejectedAlternatives,availableOrders:orders.length,geometry,
    valid:selected?'INCOMPLETE':'FAIL',sourceKind:'SYNTHETIC',modelVersion:'cnc-rev-b-1',
    warnings:[...(selected?[]:['No candidate passed the modeled travel, stock and fixture checks. Baseline retained for review.']),
      'Fixture/holder clearance, machine coordinate transform and accepted-part quality require separate verification.'],
    method:'DAG-feasible shortlist · preserve stock · minimize tool loads, then modeled cycle time'}
}

export function cursor(segments:CncSegment[],seconds:number) {
  const index=segments.findIndex(s=>seconds<s.endS)
  const segment=index<0?segments.at(-1)!:segments[index]
  const ratio=index<0?1:Math.max(0,(seconds-segment.startS)/segment.estimated_duration_s)
  const length=segment.length_mm
  const a=segment.acceleration_mm_s2
  let progress=ratio
  if(length&&a!==null&&segment.feed_rate_mm_min!==null){
    const ramp=Math.min(segment.feed_rate_mm_min/60/a,Math.sqrt(length/a))
    const duration=segment.estimated_duration_s
    const t=ratio*duration
    const remaining=duration-t
    progress=(t<ramp?a*t*t/2:remaining<ramp?length-a*remaining*remaining/2:a*ramp*(t-ramp/2))/length
  }
  const point=segment.start_position.map((x,i)=>x+(segment.end_position[i]-x)*progress) as XYZ
  const mountedTool=segment.phase==='Install tool'&&ratio>.45?segment.nextTool:
    segment.phase==='Return previous tool'&&ratio>.75?undefined:segment.tool_id
  return {segment,ratio,point,mountedTool}
}
export function stockAt(segments:CncSegment[],seconds:number,grid:Stock=stock) {
  const height=blankStock(grid)
  for(const segment of segments){
    if(segment.startS>=seconds)break
    if(segment.endS<=seconds){
      for(const [i,z] of segment.changes)height[i]=z
      continue
    }
    const tool=tools.find(t=>t.id===segment.tool_id)
    if(tool&&segment.cutting_engagement){
      const {point}=cursor(segments,seconds)
      removeStock(height,segment.start_position,point,tool.diameterMm/2,grid,toolSurface(tool))
    }
    break
  }
  return height
}
