import type {Vec3} from './designContracts'
import {stepEntities} from './designStepDatums'

const add=(a:Vec3,b:Vec3):Vec3=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]]
const sub=(a:Vec3,b:Vec3):Vec3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
const mul=(a:Vec3,k:number):Vec3=>[a[0]*k,a[1]*k,a[2]*k]
const dot=(a:Vec3,b:Vec3)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const norm=(a:Vec3)=>Math.sqrt(dot(a,a))
const mean=(v:number[])=>v.reduce((a,b)=>a+b,0)/v.length
const median=(v:number[])=>{const s=[...v].sort((a,b)=>a-b);return (s[(s.length-1)>>1]+s[s.length>>1])/2}
const next=(i:number,length:number)=>(i+1)%length
const reverse=(args:string)=>/\.F\.\s*$/i.test(args)
const zero=():Vec3=>[0,0,0]
const axes=[0,1,2] as const
const eps=1e-10

type RawFace={id:number;loops:Vec3[][];normal:Vec3;edges:Map<number,[Vec3,Vec3]>}

export const stockFrameId='dominant-orthogonal-normals-v1'
type AlphaFrame='file-axes'|typeof stockFrameId

function areaOf(loop:Vec3[]):number{
  const origin=loop[0]
  return norm(loop.reduce((sum,v,i)=>add(sum,cross(sub(v,origin),sub(loop[next(i,loop.length)],origin))),zero()))/2
}

function normalizeStockFrame(faces:RawFace[]):RawFace[]{
  const normals=faces.map(face=>face.normal)
  const areas=faces.map(({loops})=>{
    const areas=loops.map(areaOf)
    return 2*Math.max(...areas)-areas.reduce((a,b)=>a+b,0)
  })
  if(areas.some(area=>!Number.isFinite(area)||area<=eps))throw Error('Degenerate face area in frame estimation.')
  const unique:Vec3[]=[]
  for(const normal of normals)if(!unique.some(axis=>Math.abs(dot(normal,axis))>=1-1e-8))unique.push(normal)
  const margin=areas.reduce((a,b)=>a+b,0)*1e-9
  let bestScore=0
  let basis:Vec3[]|undefined
  for(const [i,x] of unique.entries())for(const candidate of unique.slice(i+1)){
    const alignment=dot(x,candidate)
    if(Math.abs(alignment)>=1e-6)continue
    const orthogonal=sub(candidate,mul(x,alignment))
    const y=mul(orthogonal,1/norm(orthogonal))
    const axes=[x,y,cross(x,y)]
    const score=normals.reduce((sum,face,index)=>
      axes.some(axis=>Math.abs(dot(axis,face))>=1-1e-7)?sum+areas[index]:sum,0)
    if(score>bestScore+margin){bestScore=score;basis=axes}
  }
  if(!basis)throw Error('No defensible orthogonal frame for planar model.')
  const frame=basis,origin=faces[0].loops[0][0]
  const cached=new Map<Vec3,Vec3>()
  function point(world:Vec3){
    const prior=cached.get(world)
    if(prior)return prior
    const offset=sub(world,origin)
    const projected=frame.map(axis=>Math.round(dot(axis,offset)*1e8)/1e8) as Vec3
    cached.set(world,projected)
    return projected
  }
  return faces.map(face=>{
    const projected=frame.map(axis=>Math.round(dot(axis,face.normal)*1e12)/1e12) as Vec3
    return {...face,normal:mul(projected,1/norm(projected)),loops:face.loops.map(loop=>loop.map(point)),
      edges:new Map([...face.edges].map(([edge,[start,end]])=>[edge,[point(start),point(end)]]))}
  })
}

export function stepAlphaGeometry(source:string,inputFrame:AlphaFrame='file-axes'){
  const rows=stepEntities(source)
  const all=[...rows.entries()]
  const solids=all.filter(([,e])=>e.kind==='MANIFOLD_SOLID_BREP')
  const advanced=all.filter(([,e])=>e.kind==='ADVANCED_FACE')
  const shell=solids.length===1?rows.get(solids[0][1].refs[0]):undefined
  if(shell?.kind!=='CLOSED_SHELL'||advanced.length<4||advanced.length>350||shell.refs.length!==advanced.length||
    new Set(shell.refs).size!==advanced.length||!shell.refs.every(id=>rows.get(id)?.kind==='ADVANCED_FACE'))
    throw Error('Expected one closed planar solid with 4–350 faces.')
  if(all.some(([,e])=>e.kind==='ITEM_DEFINED_TRANSFORMATION'||e.kind==='BREP_WITH_VOIDS'||e.kind==='MAPPED_ITEM'))
    throw Error('Mapped solids, transforms and void shells are outside the Alpha domain.')

  function entry(id:number,kind:string){
    const e=rows.get(id)
    if(e?.kind!==kind)throw Error('Expected '+kind+'; found '+(e?.kind??'unresolved reference')+'.')
    return e
  }
  function tuple(id:number,kind:string):Vec3{
    const parts=entry(id,kind).args.match(/\(([^()]+)\)\s*$/)?.[1].split(',')
    const values=parts?.map(n=>n.trim()?Number(n):NaN)
    if(values?.length!==3||!values.every(Number.isFinite))throw Error('Invalid planar STEP coordinate.')
    return values as Vec3
  }
  const vertices=new Map<number,Vec3>()
  function vertex(id:number){
    const cached=vertices.get(id)
    if(cached)return cached
    const value=tuple(entry(id,'VERTEX_POINT').refs[0],'CARTESIAN_POINT')
    vertices.set(id,value)
    return value
  }
  const inputFaces:RawFace[]=advanced.map(([id,e])=>{
    const plane=entry(e.refs.at(-1)!,'PLANE')
    const placement=entry(plane.refs[0],'AXIS2_PLACEMENT_3D')
    const direction=tuple(placement.refs[1],'DIRECTION')
    if(norm(direction)<1e-9)throw Error('Degenerate plane normal.')
    const normal=mul(direction,(reverse(e.args)?-1:1)/norm(direction))
    const loops:Vec3[][]=[],edges:RawFace['edges']=new Map()
    for(const boundId of e.refs.slice(0,-1)){
      const bound=rows.get(boundId)
      if(!bound||!['FACE_BOUND','FACE_OUTER_BOUND'].includes(bound.kind))throw Error('Unsupported planar face boundary.')
      const edgeIds=entry(bound.refs[0],'EDGE_LOOP').refs
      if(edgeIds.length<3||edgeIds.length>400)throw Error('Planar loop complexity exceeds the supported subset.')
      const sequence=edgeIds.map(edgeId=>{
        const oriented=entry(edgeId,'ORIENTED_EDGE'),edgeRef=oriented.refs[0]
        const edge=entry(edgeRef,'EDGE_CURVE')
        let [start,end,curve]=edge.refs
        if(['SURFACE_CURVE','SEAM_CURVE'].includes(rows.get(curve)?.kind??''))curve=rows.get(curve)!.refs[0]
        entry(curve,'LINE')
        if(reverse(oriented.args))[start,end]=[end,start]
        if(edges.has(edgeRef))throw Error('Repeated trim edge.')
        const a=vertex(start),b=vertex(end)
        edges.set(edgeRef,reverse(bound.args)?[b,a]:[a,b])
        return [start,end]
      })
      if(sequence.some((edge,i)=>edge[1]!==sequence[next(i,sequence.length)][0]))throw Error('Open planar loop.')
      const points=sequence.map(([start])=>vertex(start))
      if(reverse(bound.args))points.reverse()
      if(bound.kind==='FACE_OUTER_BOUND')loops.unshift(points)
      else loops.push(points)
    }
    if(!loops.length)throw Error('Face has no planar loops.')
    return {id,normal,edges,loops}
  })
  const faces=inputFrame===stockFrameId?normalizeStockFrame(inputFaces):inputFaces
  const points=faces.flatMap(face=>face.loops.flat())
  const low=axes.map(i=>points.reduce((a,v)=>Math.min(a,v[i]),Infinity)) as Vec3
  const high=axes.map(i=>points.reduce((a,v)=>Math.max(a,v[i]),-Infinity)) as Vec3
  const extent=sub(high,low),diameter=norm(extent)
  if(Math.min(...extent)<1e-9)throw Error('Degenerate planar solid.')
  const owners=new Map<number,number[]>()
  const faceData=faces.map(({loops,normal,edges},index)=>{
    const loopData=loops.map(loop=>{
      const vectors=loop.map((v,i)=>sub(loop[next(i,loop.length)],v))
      const lengths=vectors.map(norm)
      if(lengths.some(v=>v<=eps))throw Error('Zero-length planar edge.')
      const direction=vectors.map((v,i)=>mul(v,1/lengths[i]))
      const area=areaOf(loop)
      return {lengths,area,corners:direction.map((v,i)=>dot(v,direction[(i+loop.length-1)%loop.length])),loop}
    })
    const outer=loopData.reduce((a,b)=>a.area>=b.area?a:b)
    const area=2*outer.area-loopData.reduce((sum,loop)=>sum+loop.area,0)
    if(area<=eps)throw Error('Degenerate planar face area.')
    const centroid=mul(outer.loop.reduce(add,zero()),1/outer.loop.length)
    const lengths=loopData.flatMap(l=>l.lengths),perimeter=lengths.reduce((a,b)=>a+b,0)
    const corners=loopData.flatMap(l=>l.corners),average=mean(lengths)
    const span=axes.map(i=>(Math.max(...outer.loop.map(v=>v[i]))-Math.min(...outer.loop.map(v=>v[i])))/diameter).sort((a,b)=>a-b)
    const position=axes.map(i=>(centroid[i]-low[i])/extent[i]) as Vec3
    for(const edge of edges.keys()){
      const adjacent=owners.get(edge)??[]
      adjacent.push(index);owners.set(edge,adjacent)
    }
    return {area,centroid,perimeter,features:[
      perimeter/diameter,4*Math.PI*area/(perimeter*perimeter),lengths.length,loops.length-1,
      Math.min(...lengths)/diameter,Math.max(...lengths)/diameter,Math.sqrt(mean(lengths.map(v=>(v-average)**2)))/average,
      Math.min(...corners),Math.max(...corners),corners.filter(v=>Math.abs(v)>.1).length,...span,
      norm(sub(position,[.5,.5,.5])),Math.max(0,Math.min(...position.map(v=>Math.min(v,1-v)))),
      ...normal.map(Math.abs).sort((a,b)=>a-b),
    ]}
  })
  if([...owners.values()].some(owners=>owners.length!==2))throw Error('Nonmanifold planar edge.')
  const areas=faceData.map(f=>f.area),total=areas.reduce((a,b)=>a+b,0),middle=median(areas)
  const vectors=faces.map(({normal,edges},index)=>{
    const {area,centroid,perimeter,features}=faceData[index]
    const neighbors=new Set<number>()
    let longest=0,concave=0
    for(const [edge,[a,b]] of edges){
      const other=owners.get(edge)!.find(i=>i!==index)!
      neighbors.add(other)
      const delta=sub(b,a),length=norm(delta)
      longest=Math.max(longest,length)
      if(dot(delta,cross(normal,faces[other].normal))/length<-.1)concave++
    }
    const near=[...neighbors]
    const align=near.map(i=>dot(faces[i].normal,normal))
    const parallel=faces.flatMap((f,i)=>Math.abs(dot(f.normal,normal))>.995?[dot(i===index?centroid:faceData[i].centroid,normal)]:[])
    const ratios=near.map(i=>Math.log1p(areas[i]/area))
    const values=Float32Array.from([area/total,Math.log1p(area/middle),...features,
      near.length,median(ratios),Math.max(...ratios),mean(near.map(i=>faces[i].edges.size)),
      Math.min(...align),mean(align),Math.max(...align),align.filter(v=>Math.abs(v)>.1&&Math.abs(v)<.98).length,
      concave/edges.size,align.filter(v=>v>.98).length,near.reduce((sum,i)=>sum+faces[i].loops.length-1,0),
      parallel.length,(Math.max(...parallel)-Math.min(...parallel))/diameter,longest/perimeter])
    if(values.length!==34||!values.every(Number.isFinite))throw Error('Invalid Alpha feature vector.')
    return values
  })
  return {rows,ids:faces.map(f=>f.id),vectors}
}
