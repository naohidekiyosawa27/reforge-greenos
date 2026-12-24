import type {CADMesh,StepToleranceControl,StepToleranceSegment} from './designContracts'
import {stepEntities,stepMeasureMm,stepUsageFace} from './designStepDatums'

type Rows=ReturnType<typeof stepEntities>
type Target={segment:StepToleranceSegment;aspect:number}
const supported=new Map<string,StepToleranceSegment['kind']>([
  ['POSITION_TOLERANCE','position'],['FLATNESS_TOLERANCE','flatness'],
  ['PERPENDICULARITY_TOLERANCE','perpendicularity'],['PARALLELISM_TOLERANCE','parallelism'],
])
const hasName=(value:string,name:string)=>value.startsWith("'"+name+"'")
const hideStrings=(value:string)=>value.replace(/'(?:[^']|'')*'/g,"''")
const refs=(value:string)=>[...value.matchAll(/#(\d+)/g)].map(m=>Number(m[1]))
const equal=(a:number[],b:number[])=>a.length===b.length&&a.every((id,i)=>id===b[i])

function datumSequence(rows:Rows,systems:number[]){
  if(!systems.length)return []
  if(systems.length!==1)return
  const system=rows.get(systems[0])
  if(system?.kind!=='DATUM_SYSTEM'||system.refs.length<2)return
  const datums:string[]=[]
  for(const id of system.refs.slice(1)){
    const compartment=rows.get(id)
    // Common datum lists and datum material modifiers are outside this subset.
    if(compartment?.kind!=='DATUM_REFERENCE_COMPARTMENT'||compartment.refs.length!==2||
       !/,\s*#\d+\s*,\s*\$\s*$/.test(compartment.args))return
    const datum=rows.get(compartment.refs[1])
    const label=datum?.kind==='DATUM'?/'([A-Z]{1,2})'\s*$/.exec(datum.args)?.[1]:undefined
    if(!label||datums.includes(label))return
    datums.push(label)
  }
  return datums
}

function readTarget(rows:Rows,id:number,zoneForms:string[]):Target|undefined{
  const row=rows.get(id)!
  const text=hideStrings(row.args.toUpperCase())
  const kind=row.kind==='COMPLEX'?[...supported].find(([name])=>new RegExp('\\b'+name+'\\s*\\(\\s*\\)').test(text))?.[1]:supported.get(row.kind)
  if(!kind||/\bGEOMETRIC_TOLERANCE_WITH_DEFINED_|\bUNEQUALLY_DISPOSED_GEOMETRIC_TOLERANCE/.test(text))return
  const core=row.kind==='COMPLEX'?/\bGEOMETRIC_TOLERANCE\(\s*'',\s*'',\s*#(\d+)\s*,\s*#(\d+)\s*\)/.exec(text):undefined
  if(row.kind==='COMPLEX'&&!core)return
  const [measure,aspect]=core?core.slice(1).map(Number):row.refs
  const mm=stepMeasureMm(rows,measure)
  if(mm===undefined||!rows.has(aspect))return
  const systems=row.kind==='COMPLEX'?refs(/\bGEOMETRIC_TOLERANCE_WITH_DATUM_REFERENCE\s*\(\s*\(([^()]*)\)/.exec(text)?.[1]??''):row.refs.slice(2)
  if(text.includes('GEOMETRIC_TOLERANCE_WITH_DATUM_REFERENCE')&&!systems.length)return
  const datums=datumSequence(rows,systems)
  if(!datums||(['position','perpendicularity','parallelism'].includes(kind)&&!datums.length))return
  const modifierBlock=/\bGEOMETRIC_TOLERANCE_WITH_MODIFIERS\s*\(\s*\(([^()]*)\)\s*\)/.exec(text)
  if(text.includes('GEOMETRIC_TOLERANCE_WITH_MODIFIERS')&&modifierBlock?.[1].trim()!=='.MAXIMUM_MATERIAL_REQUIREMENT.')return
  const modifier=modifierBlock?'MMC':null
  if(modifier&&kind!=='position')return
  const zone=(zoneForms.length===1&&zoneForms[0]==='cylindrical or circular')?'diameter':zoneForms.length===0&&kind!=='position'?'plain':null
  if(!zone)return
  return {aspect,segment:{entity:'#'+id,kind,mm,zone,datums,modifier}}
}

export function stepToleranceBindings(rows:Rows,mesh:CADMesh):StepToleranceControl[]{
  const usage=new Map<number,{representation:number;faces:number[]}[]>()
  const children=new Map<number,number[]>()
  const zones=new Map<number,string[]>()
  const composites:{id:number;upper:number;lower:number}[]=[]
  const withheld=new Set<number>()
  const controlled=new Set<number>()
  for(const [id,row] of rows){
    const {kind,args,refs:keys}=row
    if(['GEOMETRIC_ITEM_SPECIFIC_USAGE','ITEM_IDENTIFIED_REPRESENTATION_USAGE'].includes(kind)&&keys.length>=3){
      const list=usage.get(keys[0])??[]
      list.push({representation:keys[1],faces:keys.slice(2)});usage.set(keys[0],list)
    }
    if(kind==='SHAPE_ASPECT_RELATIONSHIP'&&keys.length===2&&
       ['COMPOSITE_GROUP_SHAPE_ASPECT','COMPOSITE_SHAPE_ASPECT'].includes(rows.get(keys[0])?.kind??'')){
      const list=children.get(keys[0])??[]
      list.push(keys[1]);children.set(keys[0],list)
    }
    if(kind==='TOLERANCE_ZONE'&&keys.length>=3){
      const form=rows.get(keys.at(-1)!)
      const label=form?.kind==='TOLERANCE_ZONE_FORM'?/^'([^']+)'$/.exec(form.args.trim())?.[1]:'unknown'
      for(const id of keys.slice(1,-1)){
        const list=zones.get(id)??[];list.push(label?.toLowerCase()??'unknown');zones.set(id,list)
      }
    }
    if(kind==='GEOMETRIC_TOLERANCE_RELATIONSHIP'){
      keys.forEach(key=>withheld.add(key))
      if(hasName(args.trim(),'composite')&&keys.length===2)composites.push({id,upper:keys[0],lower:keys[1]})
    }
    if(supported.has(kind)||kind==='COMPLEX'&&/\bGEOMETRIC_TOLERANCE\b/i.test(args))controlled.add(id)
  }

  const cache=new Map<string,string|undefined>()
  function resolve(id:number){
    const shape=rows.get(id)
    const group=children.get(id)
    const aspects=group?.length?group:[id]
    if(!shape||aspects.length>80)return
    if(group&&aspects.some(child=>{
      const member=rows.get(child)
      return member?.kind!=='SHAPE_ASPECT'||member.refs[0]!==shape.refs[0]
    }))return
    const assignments=aspects.map(aspect=>usage.get(aspect))
    if(assignments.some(list=>!list?.length))return
    const locations=new Map<number,number>()
    for(const entry of assignments.flatMap(list=>list??[]))for(const face of entry.faces){
      if(rows.get(face)?.kind!=='ADVANCED_FACE'||locations.has(face)&&locations.get(face)!==entry.representation)return
      locations.set(face,entry.representation)
    }
    if(!locations.size||locations.size>100||new Set(locations.values()).size!==1)return
    const ordered=[...locations.keys()].sort((a,b)=>a-b)
    const found=ordered.map(face=>{
      const representation=locations.get(face)!
      const key=representation+':'+face
      if(!cache.has(key))cache.set(key,stepUsageFace(rows,mesh,face,representation))
      return cache.get(key)
    })
    if(found.some(face=>!face)||new Set(found).size!==ordered.length)return
    return {ordered,faceIds:found as string[]}
  }

  const targets=new Map<number,Target>()
  for(const id of controlled){
    const target=readTarget(rows,id,zones.get(id)??[])
    if(target)targets.set(id,target)
  }
  const output:StepToleranceControl[]=[]
  for(const {id,upper,lower} of composites){
    // A two-tier composite is accepted only when one relationship joins both segments.
    if(composites.filter(rel=>rel.upper===upper||rel.upper===lower||rel.lower===upper||rel.lower===lower).length!==1)continue
    const a=targets.get(upper),b=targets.get(lower)
    if(!a||!b||a.segment.kind!==b.segment.kind)continue
    const first=resolve(a.aspect),second=a.aspect===b.aspect?first:resolve(b.aspect)
    if(first&&second&&equal(first.ordered,second.ordered)){
      output.push({id:'#'+id,segments:[a.segment,b.segment],stepFaces:first.ordered.map(face=>'#'+face),faceIds:first.faceIds})
    }
  }
  for(const [id,target] of targets){
    if(withheld.has(id))continue
    const found=resolve(target.aspect)
    if(found)output.push({id:'#'+id,segments:[target.segment],stepFaces:found.ordered.map(face=>'#'+face),faceIds:found.faceIds})
  }
  return output
}
