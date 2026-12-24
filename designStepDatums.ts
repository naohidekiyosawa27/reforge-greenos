import type {CADMesh,StepDatumBinding,Vec3} from './designContracts'

type Entity={kind:string;args:string;refs:number[]}
type Surface={origin:Vec3;axis:Vec3;radius:number|null;vertices:Vec3[];arcPoints:Vec3[];sameSense:boolean}
type ModelUnit={unit:'in'|'mm'|'m';scale:number}

export function stepEntities(data:string){
  const rows=new Map<number,Entity>()
  let start=0
  for(const token of data.matchAll(/'(?:[^']|'')*'|\/\*[\s\S]*?\*\/|;/g)){
    if(token[0]!==';')continue
    const record=data.slice(start,token.index).trimStart().replace(/^(?:\/\*[\s\S]*?\*\/\s*)+/,'')
    start=token.index+1
    const match=/^#(\d+)\s*=\s*([A-Z][A-Z_0-9]*)?\s*\(([\s\S]*)\)\s*$/i.exec(record)
    if(!match)continue
    const [,id,type,args]=match,key=Number(id)
    if(rows.has(key))return new Map<number,Entity>()
    const refs=Array.from(args.matchAll(/'(?:[^']|'')*'|#(\d+)/g),m=>m[1]).filter(Boolean).map(Number)
    rows.set(key,{kind:type?.toUpperCase()??'COMPLEX',args,refs})
  }
  return rows
}

const refPattern=/#(\d+)/
const coordinate=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?$/i
const delta=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
const dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const same=(a:Vec3,b:Vec3,epsilon:number)=>Math.abs(a[0]-b[0])<=epsilon&&Math.abs(a[1]-b[1])<=epsilon&&Math.abs(a[2]-b[2])<=epsilon
function normalized(v:Vec3):Vec3|undefined{
  const length=Math.hypot(...v)
  return length>1e-8?v.map(n=>n/length) as Vec3:undefined
}
function tuple(entity:Entity|undefined):Vec3|undefined{
  const value=entity?.args.match(/\(([^()]+)\)\s*$/)?.[1].split(',').map(v=>v.trim())
  return value?.length===3&&value.every(n=>coordinate.test(n)&&Number.isFinite(Number(n)))?value.map(Number) as Vec3:undefined
}

function lengthScale(rows:Map<number,Entity>,row:Entity|undefined,depth=0):number|undefined{
  if(!row||depth>3||!(/\bLENGTH_UNIT\s*\(/i.test(row.args)||row.kind==='LENGTH_UNIT'))return
  if(/\bSI_UNIT\s*\(\s*\.MILLI\.\s*,\s*\.METRE\./i.test(row.args))return 1
  if(/\bSI_UNIT\s*\(\s*\$\s*,\s*\.METRE\./i.test(row.args))return 1000
  const conversion=row.args.match(/\bCONVERSION_BASED_UNIT\s*\('(?:[^']|'')*'\s*,\s*#(\d+)\s*\)/i)
  const measure=conversion?rows.get(Number(conversion[1])):undefined
  const magnitude=measure?.args.match(/\bLENGTH_MEASURE\s*\(\s*([^()]+)\s*\)/i)?.[1].trim()
  const base=measure?.kind==='LENGTH_MEASURE_WITH_UNIT'?lengthScale(rows,rows.get(measure.refs[0]),depth+1):undefined
  if(!base||!magnitude||!coordinate.test(magnitude))return
  const scale=base*Number(magnitude)
  return scale>0&&Number.isFinite(scale)?scale:undefined
}

export function stepMeasureMm(rows:ReturnType<typeof stepEntities>,id:number){
  const measure=rows.get(id)
  if(!measure||!['COMPLEX','LENGTH_MEASURE_WITH_UNIT'].includes(measure.kind))return
  const value=/\b(?:POSITIVE_)?LENGTH_MEASURE\(\s*([^()]+)\s*\)\s*,\s*#(\d+)/i.exec(measure.args)
  if(!value||!coordinate.test(value[1].trim()))return
  const scale=lengthScale(rows,rows.get(Number(value[2])))
  const mm=scale===undefined?NaN:Number(value[1])*scale
  return Number.isFinite(mm)&&mm>0?mm:undefined
}

function representationScale(rows:Map<number,Entity>,id:number):number|undefined{
  const representation=rows.get(id)
  if(representation?.kind!=='ADVANCED_BREP_SHAPE_REPRESENTATION')return
  const context=rows.get(representation.refs.at(-1)!)
  const units=context?.args.match(/\bGLOBAL_UNIT_ASSIGNED_CONTEXT\s*\(\s*\(([^()]*)\)/i)?.[1]
  if(!units)return
  const values=Array.from(units.matchAll(/#(\d+)/g),m=>lengthScale(rows,rows.get(Number(m[1])))).filter(n=>n!==undefined)
  return values.length===1?values[0]:undefined
}

export function stepModelLengthUnit(data:string):ModelUnit|undefined{
  const rows=stepEntities(data)
  const scales=new Set<number>()
  for(const [id,row] of rows){
    if(row.kind!=='ADVANCED_BREP_SHAPE_REPRESENTATION')continue
    const scale=representationScale(rows,id)
    if(scale===undefined)return
    scales.add(scale)
  }
  if(scales.size!==1)return
  const scale=[...scales][0]
  const unit=([[1,'mm'],[25.4,'in'],[1000,'m']] as const).find(([factor])=>Math.abs(factor-scale)<1e-7)?.[1]
  return unit?{unit,scale}:undefined
}

function axisPlacement(rows:Map<number,Entity>,id:number){
  const placement=rows.get(id)
  if(placement?.kind!=='AXIS2_PLACEMENT_3D')return
  // Preserve the optional axis slot so a supplied reference direction cannot become the axis.
  const position=placement.args.replace(/^'(?:[^']|'')*'\s*,/,'').split(',')
  const origin=tuple(rows.get(Number(refPattern.exec(position[0])?.[1])))
  const direction=position[1]?.trim()==='$'?[0,0,1] as Vec3:tuple(rows.get(Number(refPattern.exec(position[1]??'')?.[1])))
  const axis=direction&&normalized(direction)
  const reference=tuple(rows.get(Number(refPattern.exec(position[2]??'')?.[1])))
  return origin&&axis?{origin,axis,reference}:undefined
}

function circularEdgePoints(rows:Map<number,Entity>,edge:Entity,start:Vec3,end:Vec3,scale:number):Vec3[]{
  const circle=rows.get(edge.refs[2])
  if(circle?.kind!=='CIRCLE'||same(start,end,1e-5))return []
  const placement=axisPlacement(rows,circle.refs[0])
  const radius=Number(circle.args.slice(circle.args.lastIndexOf(',')+1))*scale
  if(!placement?.reference||!Number.isFinite(radius)||radius<=0)return []
  const {origin,axis,reference}=placement,center=origin.map(n=>n*scale) as Vec3
  const y=normalized(cross(axis,reference))
  if(!y)return []
  const x=cross(y,axis)
  const angle=(p:Vec3)=>{const r=delta(p,center);return Math.atan2(dot(r,y),dot(r,x))}
  const dir=/\.T\.\s*$/i.test(edge.args)?1:-1,startAngle=angle(start)
  const full=2*Math.PI,sweep=((dir*(angle(end)-startAngle))%full+full)%full
  if(sweep<.01)return []
  return [.25,.5,.75].map(t=>{
    const alpha=startAngle+dir*sweep*t
    return center.map((coord,i)=>coord+radius*(x[i]*Math.cos(alpha)+y[i]*Math.sin(alpha))) as Vec3
  })
}

function surfaceOf(rows:Map<number,Entity>,face:number,scale:number):Surface|undefined{
  const item=rows.get(face)
  if(item?.kind!=='ADVANCED_FACE')return
  const geometry=rows.get(item.refs.at(-1)!)
  if(!geometry||!['PLANE','CYLINDRICAL_SURFACE'].includes(geometry.kind))return
  const placement=axisPlacement(rows,geometry.refs[0])
  if(!placement)return
  const {origin,axis}=placement
  const radius=geometry.kind==='CYLINDRICAL_SURFACE'?Number(geometry.args.slice(geometry.args.lastIndexOf(',')+1))*scale:null
  if(radius!==null&&(!Number.isFinite(radius)||radius<=0))return
  const vertices=new Map<number,Vec3>()
  const arcPoints:Vec3[]=[]
  const bounds=item.refs.slice(0,-1)
  if(!bounds.length)return
  for(const id of bounds){
    const bound=rows.get(id)
    if(!bound||!['FACE_BOUND','FACE_OUTER_BOUND'].includes(bound.kind))return
    const loop=rows.get(bound.refs[0])
    if(!loop||loop.kind!=='EDGE_LOOP'||!loop.refs.length)return
    for(const edgeId of loop.refs){
      const edge=rows.get(edgeId)
      const curve=edge?.kind==='ORIENTED_EDGE'?rows.get(edge.refs.at(-1)!):null
      if(curve?.kind!=='EDGE_CURVE'||curve.refs.length!==3)return
      for(const vertexId of curve.refs.slice(0,2)){
        if(vertices.has(vertexId))continue
        const vertex=rows.get(vertexId)
        const point=vertex?.kind==='VERTEX_POINT'?tuple(rows.get(vertex.refs[0])):null
        if(!point||vertices.size>400)return
        vertices.set(vertexId,point.map(n=>n*scale) as Vec3)
      }
      if(radius!==null&&arcPoints.length<60)
        arcPoints.push(...circularEdgePoints(rows,curve,vertices.get(curve.refs[0])!,vertices.get(curve.refs[1])!,scale))
    }
  }
  if(vertices.size<(radius===null?3:2))return
  return {origin:origin.map(n=>n*scale) as Vec3,axis,radius,vertices:[...vertices.values()],arcPoints,
    sameSense:/\.T\.\s*$/i.test(item.args)}
}

function matchingFaces(mesh:CADMesh,surface:Surface){
  const {vertices,origin,axis,radius}=surface,epsilon=.065
  const span=vertices.map(v=>dot(delta(v,origin),axis))
  const low=Math.min(...span),high=Math.max(...span)
  const matches=mesh.faces.filter(({first,last,bounds})=>{
    if(!vertices.every(v=>v.every((n,i)=>n>=bounds.min[i]-epsilon&&n<=bounds.max[i]+epsilon)))return false
    const seenVertices=new Set<number>()
    let min=Infinity,max=-Infinity
    for(let i=first*3;i<(last+1)*3;i++){
      const vertex=mesh.indices[i]
      if(seenVertices.has(vertex))continue
      seenVertices.add(vertex)
      const p=mesh.positions.slice(vertex*3,vertex*3+3)
      const vector=delta([p[0],p[1],p[2]],origin),axial=dot(vector,axis)
      const error=radius===null?Math.abs(axial):Math.abs(Math.sqrt(Math.max(0,dot(vector,vector)-axial**2))-radius)
      if(error>epsilon)return false
      min=Math.min(min,axial);max=Math.max(max,axial)
    }
    if(radius!==null&&(Math.abs(min-low)>epsilon||Math.abs(max-high)>epsilon))return false
    // A planar patch sharing an infinite plane is insufficient. Verify the
    // explicit trim vertices against the vertices of this tessellated face.
    return vertices.every(v=>[...seenVertices].some(i=>same(v,[mesh.positions[i*3],mesh.positions[i*3+1],mesh.positions[i*3+2]],epsilon)))
  })
  if(matches.length<2||!surface.arcPoints.length)return matches.map(face=>face.id)
  // Split cylindrical patches can share their cylinder and their seam
  // vertices. The directed trim arcs distinguish their physical coverage.
  const point=(i:number):Vec3=>{
    const j=mesh.indices[i]*3
    return [mesh.positions[j],mesh.positions[j+1],mesh.positions[j+2]]
  }
  const nearSegment=(p:Vec3,a:Vec3,b:Vec3)=>{
    const ray=delta(b,a),offset=delta(p,a),length2=dot(ray,ray)
    const t=length2>0?Math.max(0,Math.min(1,dot(offset,ray)/length2)):0
    return Math.hypot(offset[0]-t*ray[0],offset[1]-t*ray[1],offset[2]-t*ray[2])<=epsilon
  }
  return matches.filter(face=>surface.arcPoints.every(p=>{
    for(let i=face.first*3;i<(face.last+1)*3;i+=3){
      const a=point(i),b=point(i+1),c=point(i+2)
      if(nearSegment(p,a,b)||nearSegment(p,b,c)||nearSegment(p,c,a))return true
    }
    return false
  })).map(face=>face.id)
}

export function matchStepPlanarFaces(rows:ReturnType<typeof stepEntities>,ids:number[],mesh:CADMesh,scale:number){
  const surfaces=ids.map(id=>surfaceOf(rows,id,scale))
  if(surfaces.some(surface=>!surface||surface.radius!==null))return null
  const planar=surfaces as Surface[]
  function mapAll(values:Surface[]){
    const faces=new Map<number,string>(),assigned=new Set<string>()
    for(const [index,surface] of values.entries()){
      const matches=matchingFaces(mesh,surface)
      if(matches.length!==1||assigned.has(matches[0]))return null
      faces.set(ids[index],matches[0]);assigned.add(matches[0])
    }
    return faces
  }
  const direct=mapAll(planar)
  // Single-solid representations can carry a root location which OCCT applies
  // when tessellating. Check the declared transform against the entire face set.
  const representations=[...rows.values()].filter(row=>row.kind==='ADVANCED_BREP_SHAPE_REPRESENTATION'&&
    row.refs.some(ref=>rows.get(ref)?.kind==='MANIFOLD_SOLID_BREP'))
  if(representations.length!==1)return direct
  const placements=representations[0].refs.filter(ref=>rows.get(ref)?.kind==='AXIS2_PLACEMENT_3D')
  if(placements.length!==1)return direct
  const placement=axisPlacement(rows,placements[0])
  if(!placement?.reference)return direct
  const z=placement.axis,y=normalized(cross(z,placement.reference))
  if(!y)return direct
  const x=cross(y,z)
  if(same(x,[1,0,0],1e-9)&&same(z,[0,0,1],1e-9)&&same(placement.origin,[0,0,0],1e-9))return direct
  const rotate=(p:Vec3):Vec3=>[
    p[0]*x[0]+p[1]*y[0]+p[2]*z[0],
    p[0]*x[1]+p[1]*y[1]+p[2]*z[1],
    p[0]*x[2]+p[1]*y[2]+p[2]*z[2],
  ]
  const move=(p:Vec3):Vec3=>rotate(p).map((value,i)=>value+scale*placement.origin[i]) as Vec3
  const placed=mapAll(planar.map(surface=>({...surface,origin:move(surface.origin),axis:rotate(surface.axis),
    vertices:surface.vertices.map(move),arcPoints:surface.arcPoints.map(move)})))
  if(direct&&placed&&ids.some(id=>direct.get(id)!==placed.get(id)))return null
  return direct??placed
}

export function stepUsageFace(rows:ReturnType<typeof stepEntities>,mesh:CADMesh,id:number,representation:number){
  const scale=representationScale(rows,representation)
  const surface=scale===undefined?undefined:surfaceOf(rows,id,scale)
  const matches=surface?matchingFaces(mesh,surface):[]
  return matches.length===1?matches[0]:undefined
}

export function stepDatumBindings(data:string,meshes:CADMesh[],parsed?:ReturnType<typeof stepEntities>):StepDatumBinding[]{
  if(meshes.length!==1||!(/AP242/i.test(data.slice(0,6000))&&/\bDATUM_FEATURE\s*\(/i.test(data)))return []
  const rows=parsed??stepEntities(data)
  const relation=new Map<number,Set<number>>(),usages=new Map<number,Map<number,number>>(),labels=new Map<number,string>()
  const add=(map:Map<number,Set<number>>,key:number,values:number[])=>{
    const bucket=map.get(key)??new Set<number>()
    values.forEach(value=>bucket.add(value));map.set(key,bucket)
  }
  for(const [id,{kind,args,refs}] of rows){
    if(kind==='DATUM'){
      const label=/'([A-Z]{1,2})'\s*$/.exec(args)?.[1]
      if(label)labels.set(id,label)
    }
    if(kind==='SHAPE_ASPECT_RELATIONSHIP'&&refs.length===2){
      add(relation,refs[0],[refs[1]]);add(relation,refs[1],[refs[0]])
    }
    if((kind==='GEOMETRIC_ITEM_SPECIFIC_USAGE'||kind==='ITEM_IDENTIFIED_REPRESENTATION_USAGE')&&refs.length>=3){
      const items=usages.get(refs[0])??new Map<number,number>()
      for(const ref of refs.slice(2))items.set(ref,refs[1])
      usages.set(refs[0],items)
    }
  }
  const results:StepDatumBinding[]=[]
  for(const [id,label] of labels){
    const features=[...(relation.get(id)??[])].filter(ref=>rows.get(ref)?.kind==='DATUM_FEATURE')
    const assigned=new Map<number,number>()
    for(const feature of features){
      const aspects=[...(relation.get(feature)??[])].filter(ref=>rows.get(ref)?.kind==='SHAPE_ASPECT')
      for(const ref of [feature,...aspects])for(const [face,representation] of usages.get(ref)??[])assigned.set(face,representation)
    }
    const faceIds=new Set<string>()
    let viewDirection:Vec3|undefined
    let status:StepDatumBinding['status']=features.length===1&&assigned.size>0?'matched':features.length>1?'ambiguous':'unsupported'
    for(const [face,representation] of assigned){
      const scale=representationScale(rows,representation)
      const surface=scale===undefined?undefined:surfaceOf(rows,face,scale)
      const found=surface?matchingFaces(meshes[0],surface):[]
      if(found.length===1&&surface){
        faceIds.add(found[0])
        const sign=surface.radius!==null||surface.sameSense?1:-1
        viewDirection??=surface.axis.map(n=>sign*n) as Vec3
      }
      else if(found.length>1)status='ambiguous'
      else if(status==='matched')status='unsupported'
    }
    if(status==='matched'&&faceIds.size!==assigned.size)status='ambiguous'
    results.push({label,faceIds:status==='matched'?[...faceIds]:[],stepFaces:[...assigned.keys()].map(id=>'#'+id),status,
      viewDirection:status==='matched'?viewDirection:undefined})
  }
  // A repeated label in more than one datum definition needs its own scope.
  return results.filter((row,i)=>results.findIndex(other=>other.label===row.label)===i).map(row=>
    results.filter(other=>other.label===row.label).length===1?row:{...row,status:'ambiguous',faceIds:[],viewDirection:undefined})
}
