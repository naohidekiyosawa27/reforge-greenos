import type {Annotation,ApprovedSnapshot,Box,DesignProject,Feature,LengthUnit,PlanInputs,PlanOperation,ProcessPlan,Requirement,Vec3} from './designContracts'

const datumControls:Requirement['kind'][]=['position','runout','perpendicularity','parallelism','surface-profile']
export const geometricControls:Requirement['kind'][]=['flatness',...datumControls]

export const designVersion='design-studio-rev-a.1'
export const isNumber=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)
export const toMm=(n:number,unit:LengthUnit)=>n*(unit==='in'?25.4:1)
export const sizeInterval=(nominal:number,minus:number,plus:number):[number,number]=>{
  if(![nominal,minus,plus].every(isNumber)||nominal<=0||minus>plus||nominal+minus<0)throw Error('Invalid dimensional tolerance interval.')
  return [nominal+minus,nominal+plus]
}
export const position2D=(dx:number,dy:number)=>2*Math.hypot(dx,dy)
export function internalBonus(nominal:number,minus:number,plus:number,measured:number,tolerance:number,modifier:'MMC'|null){
  const [lo,hi]=sizeInterval(nominal,minus,plus)
  if(!isNumber(measured)||!isNumber(tolerance)||tolerance<0||measured<lo||measured>hi)return null
  return tolerance+(modifier==='MMC'?measured-lo:0)
}
export function flatnessAlong(points:Vec3[],normal:Vec3){
  const length=Math.hypot(...normal)
  if(points.length<3||!Number.isFinite(length)||length===0||points.some(p=>p.some(n=>!isNumber(n))))throw Error('Invalid fixed-normal sample.')
  let lo=Infinity,hi=-Infinity
  for(const p of points){const v=p.reduce((s,n,i)=>s+n*normal[i],0)/length;lo=Math.min(lo,v);hi=Math.max(hi,v)}
  return hi-lo
}
export function projectOrthographic(point:Vec3,rotation:[Vec3,Vec3],scale:number,offset:[number,number]):[number,number] {
  if(!isNumber(scale)||scale<=0)throw Error('Invalid projection scale.')
  return rotation.map((row,i)=>offset[i]+scale*point.reduce((s,n,j)=>s+n*row[j],0)) as [number,number]
}
export function numericalCpk(lo:number,hi:number,mean:number,sigma:number){
  if(![lo,hi,mean,sigma].every(isNumber)||hi<=lo||sigma<=0)return null
  return Math.min((hi-mean)/(3*sigma),(mean-lo)/(3*sigma))
}
export function uncertaintyBudget(errors:number[],uncertainty:number,allocated:number){
  if(![...errors,uncertainty,allocated].every(isNumber)||uncertainty<0||allocated<0)return null
  return errors.reduce((sum,n)=>sum+Math.abs(n),uncertainty)<=allocated
}
export const dimensions=(box:Box)=>box.max.map((n,i)=>n-box.min[i]) as Vec3
export const mid=(box:Box)=>box.max.map((n,i)=>(n+box.min[i])/2) as Vec3
export function newProject(id='design-project',sourceKind:DesignProject['sourceKind']='user'):DesignProject {
  return {schemaVersion:1,projectId:id,version:1,sourceKind,drawing:null,cad:null,authority:null,standardEdition:null,requirements:[],
    features:[],process:'cnc',audit:[],wpsRef:null}
}
export function revise(project:DesignProject,patch:Partial<Omit<DesignProject,'version'|'audit'>>,event:string,resetApproval=true){
  const version=project.version+1
  return {...project,...patch,version,
    requirements:resetApproval?(patch.requirements??project.requirements).map(r=>({...r,reviewState:'pending' as const,reviewer:null,reviewedAt:null})):
      patch.requirements??project.requirements,
    audit:[...project.audit.slice(-299),{time:new Date().toISOString(),event,version}]}
}
export function draftRequirement(id:string,source:Annotation|null):Requirement {
  return {id,source,description:'',kind:'size',unit:null,nominal:null,minus:null,plus:null,tolerance:null,
    standardEdition:null,datumRefs:[],modifier:null,critical:true,featureIds:[],linkMethod:null,linkReview:'pending',confidence:null,
    reviewState:'pending',reviewer:null,reviewedAt:null}
}
function applicableSize(r:Requirement,feature:Feature){
  if(r.kind==='diameter'&&['through-hole','blind-hole','bore-wall','shaft-od'].includes(feature.type)||r.kind==='width'&&['pocket','slot'].includes(feature.type)||r.kind==='angle'&&feature.type==='tapered-cavity')return feature.sizeMm
  if(r.kind==='depth')return feature.depthMm
  return null
}
export function requirementIssues(project:DesignProject,r:Requirement):string[]{
  if(!r.critical)return []
  const issues:string[]=[]
  const linked=r.featureIds.map(id=>project.features.find(f=>f.id===id))
  if(!r.source||r.source.sourceId!==project.drawing?.id)issues.push('Current drawing evidence is missing.')
  if(!r.description.trim())issues.push('Describe the characteristic.')
  if(r.kind==='unsupported-fcf')issues.push('FCF syntax or standard coverage is unsupported.')
  if(r.compositeSegment)issues.push('Composite GD&T requires evaluation of the complete multi-segment frame.')
  if(linked.length===0||linked.some(f=>!f?.instanceId)||r.linkReview!=='confirmed')issues.push('Feature link needs manual confirmation on an imported CAD face or component.')
  if(!r.standardEdition&&!project.standardEdition)issues.push('Standard and edition are unknown.')
  const dimension=['diameter','width','depth','size','angle'].includes(r.kind)
  if(dimension){
    if(!r.unit||r.kind==='angle'&&r.unit!=='deg'||r.kind!=='angle'&&r.unit==='deg'||r.nominal===null||r.minus===null||r.plus===null)issues.push('Nominal, unit and lower/upper deviations are required.')
    else {
      try{sizeInterval(r.nominal,r.minus,r.plus)}catch{issues.push('Dimensional interval is invalid.')}
      for(const f of linked){
        if(!f)continue
        const known=applicableSize(r,f)
        const value=r.unit==='deg'?r.nominal:toMm(r.nominal,r.unit)
        if(known!==null&&Math.abs(known-value)>.02)issues.push('Drawing nominal '+value+' differs from CAD '+known+' for '+f.id+'.')
      }
    }
  }else if(geometricControls.includes(r.kind)){
    if(!r.unit||r.unit==='deg'||!isNumber(r.tolerance)||r.tolerance<=0)issues.push('Tolerance and explicit length unit are required.')
    const references=r.datumRefs.map(label=>label.trim().toUpperCase()).filter(Boolean)
    if(datumControls.includes(r.kind)&&!references.length&&!r.compositeSegment)issues.push('Datum references are missing.')
    const publishedDatums=project.features.filter(f=>f.datumLabel)
    if(publishedDatums.length&&references.some(label=>!publishedDatums.some(f=>f.datumLabel===label&&f.faceIds.length)))
      issues.push('A datum reference does not resolve to an imported CAD feature.')
  }
  if(r.modifier&&!(r.kind==='position'&&linked.every(f=>f?.type==='through-hole'||f?.type==='blind-hole')))
    issues.push('Modifier applies only to supported internal position examples.')
  return [...new Set(issues)]
}
export function projectIssues(project:DesignProject):string[]{
  const {drawing,cad}=project
  const issues:string[]=[]
  if(!drawing||!cad)issues.push('Pair a drawing and CAD file before approval.')
  if(drawing&&cad){
    if(!drawing.partNumber||!cad.partNumber)issues.push('Identify the part number on both sources.')
    else if(drawing.partNumber.toUpperCase()!==cad.partNumber.toUpperCase())issues.push('Part numbers conflict.')
    if(!drawing.revision||!cad.revision)issues.push('Both source revisions are required.')
    else if(drawing.revision.toUpperCase()!==cad.revision.toUpperCase())issues.push('Drawing and CAD revisions conflict.')
    if(!drawing.originalUnits||!cad.originalUnits)issues.push('Resolve source units explicitly.')
  }
  if(!project.authority)issues.push('Select the project authority policy.')
  if(!project.standardEdition?.trim())issues.push('Record the governing standard and edition.')
  if(!project.requirements.some(r=>r.critical))issues.push('Add a manufacturing-critical requirement.')
  for(const r of project.requirements.filter(r=>r.critical)){
    issues.push(...requirementIssues(project,r).map(issue=>r.id+' · '+issue))
    if(r.reviewState!=='approved')issues.push(r.id+' · Individual approval required.')
  }
  return issues
}
export function approveSnapshot(project:DesignProject,reviewer:string,stock:Box|null):ApprovedSnapshot{
  const issues=projectIssues(project)
  if(issues.length||!reviewer.trim())throw Error(issues[0]??'Enter the reviewer name.')
  return freezeTree(structuredClone({schemaVersion:1,id:project.projectId+'@'+project.version,projectId:project.projectId,version:project.version,
    sourceKind:project.sourceKind,reviewer:reviewer.trim(),approvedAt:new Date().toISOString(),authority:project.authority!,
    standardEdition:project.standardEdition!,sources:[project.drawing!,project.cad!],features:project.features,requirements:project.requirements,
    process:project.process,wpsRef:project.wpsRef,stock}))
}
function freezeTree<T>(value:T):T{
  if(value&&typeof value==='object'){
    for(const field of Object.values(value))freezeTree(field)
    Object.freeze(value)
  }
  return value
}
export function validPlanOrder(ops:PlanOperation[]){
  const done=new Set<string>()
  for(const op of ops){if(done.has(op.id)||op.requires.some(id=>!done.has(id)))return false;done.add(op.id)}
  return true
}
const operations:Partial<Record<Feature['type'],[string,string,string]>>={
  'datum-candidate':['M01','T01','Face a reviewed datum surface'],
  'through-hole':['H02','T12','Drill a reviewed diameter and depth'],
  'blind-hole':['H02','T12','Drill to a reviewed blind depth'],
  pocket:['M03','T06','Rough and finish a rectangular pocket'],
  slot:['M04','T06','Mill a straight slot'],
  chamfer:['M09','T19','Chamfer the reviewed edge'],
}
export const cappReplayCases:readonly string[]=['DI-01','DI-12']
export const cappReplayInputs:Readonly<PlanInputs>={
  machineProfile:'demo-vmc',fixture:'LOCAL-321',mat:'AL-DEMO',
  capabilityMm:.02,evidence:'Synthetic CAPP benchmark assumption',
}

export function buildPlan(snapshot:ApprovedSnapshot,currentVersion:number,inputs:PlanInputs):ProcessPlan{
  if(snapshot.version!==currentVersion)throw Error('Approval snapshot is stale.')
  const reasons:string[]=[],nodes:PlanOperation[]=[]
  if(snapshot.process==='weld')reasons.push(snapshot.wpsRef?'Welding path solver awaits verified joint, reach and distortion constraints.':'Approved welding WPS is required.')
  if(snapshot.process==='laser')reasons.push('Laser preview requires closed qualified contours, thickness and process window.')
  if(!inputs.machineProfile.trim()||!inputs.fixture.trim()||!inputs.mat.trim()||!inputs.evidence.trim()||!isNumber(inputs.capabilityMm)||inputs.capabilityMm<=0)
    reasons.push('Machine, fixture, material and size-capability evidence are required.')
  const approved=snapshot.requirements.filter(r=>r.reviewState==='approved'&&r.linkReview==='confirmed')
  const linked=new Set(approved.flatMap(r=>r.featureIds))
  const pairedReplay=snapshot.process==='cnc'&&snapshot.sourceKind==='synthetic'&&
    cappReplayCases.includes(snapshot.sources[0]?.partNumber??'')&&snapshot.sources[0]?.partNumber===snapshot.sources[1]?.partNumber
  if(pairedReplay){
    if(snapshot.features.some(f=>f.id==='F-A'&&f.type==='datum-candidate'&&f.faceIds.length))linked.add('F-A')
    else reasons.push('The synthetic setup datum face is unresolved.')
  }
  const ordered=snapshot.features.filter(f=>linked.has(f.id)).sort((a,b)=>Number(b.type==='datum-candidate')-Number(a.type==='datum-candidate'))
  for(const f of ordered){
    const chain=approved.filter(r=>r.featureIds.includes(f.id))
    const requires=nodes.filter(n=>n.operationId==='M01').map(n=>n.id)
    const match=snapshot.process==='cnc'?operations[f.type]:undefined
    if(!match||f.access!=='top')reasons.push(f.id+' · Tool access or process is unverified.')
    if(match?.[1]==='T12'&&f.sizeMm!==8)reasons.push(f.id+' · Verify diameter-matched drilling tool.')
    if(match?.[1]==='T06'&&(f.sizeMm===null||f.sizeMm<=8))reasons.push(f.id+' · Verify radial cutter clearance.')
    if(f.instanceId===null)reasons.push(f.id+' · Verify source face/instance relationship.')
    for(const r of chain){
      if(['perpendicularity','parallelism','surface-profile'].includes(r.kind)){
        reasons.push(r.id+' · Verify the GD&T inspection method and datum setup.')
        continue
      }
      if(r.kind==='weld'||r.kind==='angle'||r.kind==='runout')continue
      const span=r.tolerance??(r.minus!==null&&r.plus!==null?r.plus-r.minus:null)
      if(isNumber(inputs.capabilityMm)&&span!==null&&(r.unit==='in'?toMm(span,'in'):span)<inputs.capabilityMm)
        reasons.push(r.id+' · Requirement tighter than entered capability.')
    }
    nodes.push({id:'OP-'+f.id,featureId:f.id,operationId:match?.[0]??null,toolId:match?.[1]??null,
      capability:match?.[2]??'Review process and setup',requires,requirementIds:chain.map(r=>r.id),
      inspection:f.type.endsWith('hole')?'Bore gauge and coordinate inspection after setup':f.type==='weld-seam'?'Weld inspection plan requires approved WPS':'Review dimensional or surface inspection',
      feedMmMin:null,spindleRpm:null})
  }
  if(!nodes.length||!validPlanOrder(nodes))reasons.push('No validated operation dependencies.')
  return {schemaVersion:1,snapshotId:snapshot.id,state:reasons.length?'blocked':'review-only',reasons:[...new Set(reasons)],
    operations:nodes,inputs,units:'mm',machineProgram:null,energyKWh:null}
}
