import type {Box,CADModel,Feature,Vec3} from './designContracts'
import {dimensions,mid} from './designEngine'
import {faceVertices} from './designImport'

export type FixtureFeature=Omit<Feature,'faceIds'|'instanceId'|'method'>&{faceBounds:Box[]}
const near=(a:number,b:number,tol=.12)=>Math.abs(a-b)<=tol
export function bindFixtureFeatures(definitions:FixtureFeature[],cad:CADModel):Feature[]{
  const faces=cad.meshes.flatMap(m=>m.faces)
  return definitions.map(({faceBounds,...definition})=>{
    const matches=faceBounds.flatMap(box=>{
      const exact=faces.filter(f=>f.bounds.min.every((n,i)=>near(n,box.min[i]))&&f.bounds.max.every((n,i)=>near(n,box.max[i])))
      return exact.length===1?exact:[]
    })
    return {...definition,method:'synthetic-recipe',faceIds:matches.map(f=>f.id),instanceId:matches[0]?.instanceId??null,
      note:matches.length===faceBounds.length?definition.note:'Fixture face correspondence not unique. Review manually.'}
  })
}
const sameXY=(a:Box,b:Box)=>[0,1].every(i=>near(a.min[i],b.min[i])&&near(a.max[i],b.max[i]))
function radialSense(points:number[],c:Vec3){
  let dot=0,count=0
  for(let i=0;i<points.length;i+=9){
    const x1=points[i+3]-points[i],y1=points[i+4]-points[i+1],z1=points[i+5]-points[i+2]
    const x2=points[i+6]-points[i],y2=points[i+7]-points[i+1],z2=points[i+8]-points[i+2]
    const nx=y1*z2-z1*y2,ny=z1*x2-x1*z2,nz=x1*y2-y1*x2
    const norm=Math.hypot(nx,ny,nz)
    if(norm<=1e-7)continue
    const x=(points[i]+points[i+3]+points[i+6])/3-c[0],y=(points[i+1]+points[i+4]+points[i+7])/3-c[1]
    dot+=(x*nx+y*ny)/(Math.hypot(x,y)*norm);count++
  }
  return count?dot/count:0
}

/** Strict vertical 2.5D rules over OCCT face groups. Dimensions are tessellation estimates. */
export function discoverFaces(model:CADModel):Feature[]{
  if(model.kind!=='tessellated B-rep')return []
  const known:Feature[]=[]
  for(const mesh of model.meshes){
    const stock=model.bounds
    for(const face of mesh.faces){
      const [dx,dy,dz]=dimensions(face.bounds), point=mid(face.bounds), verts=()=>faceVertices(mesh,face.first,face.last)
      const base:Feature={id:'F-'+face.id,label:'Unclassified face',type:'unknown',faceIds:[face.id],instanceId:face.instanceId,
        sizeMm:null,depthMm:null,centerMm:point,axis:null,access:'unverified',method:'cad-kernel',note:'No supported deterministic feature rule matched.'}
      const axis:Vec3=[0,0,1]
      if(near(dz,0,.002)&&near(face.bounds.max[2],stock.max[2])&&dx>1&&dy>1){
        known.push({...base,label:'Top planar datum candidate',type:'datum-candidate',axis,access:'top',note:'Planar face group. Datum designation requires approval.'});continue
      }
      if(dx>1&&dy>1&&dz>1&&near(dx,dy)&&model.meshes.length===1){
        const positions=verts(),rad=(dx+dy)/4
        const circular=positions.length>=108&&positions.every((n,i)=>i%3===2||i%3===1||
          near(Math.hypot(n-point[0],positions[i+1]-point[1]),rad,.12))
        if(circular&&radialSense(positions,point)<-.8){
          const reachesTop=near(face.bounds.max[2],stock.max[2])
          const through=reachesTop&&near(face.bounds.min[2],stock.min[2])
          const blind=reachesTop&&mesh.faces.some(cap=>near(cap.bounds.max[2],face.bounds.min[2])&&near(dimensions(cap.bounds)[2],0,.002)&&sameXY(cap.bounds,face.bounds))
          known.push({...base,type:through?'through-hole':blind?'blind-hole':'bore-wall',
            label:through?'Vertical through-hole candidate':blind?'Vertical blind-hole candidate':'Internal cylindrical wall candidate',
            sizeMm:Math.round(rad*2000)/1000,depthMm:dz,axis,access:through||blind?'top':'unverified',
            note:through||blind?'Circular face, inward triangle normals and end extents. Diameter is a tessellation estimate; verify nominal and accessibility.'
              :'Inward cylindrical STEP face. Diameter and axial span are tessellation estimates. Hole extent and tool access require review.'})
          continue
        }
      }
      if(model.meshes.length===1&&near(dz,0,.002)&&dx>1&&dy>1&&face.bounds.min[2]>stock.min[2]+.1&&face.bounds.max[2]<stock.max[2]-.1){
        const flush=(wall:Box,axis:number,end:number)=>{
          const other=1-axis
          return near(wall.min[axis],end)&&near(wall.max[axis],end)&&near(wall.min[other],face.bounds.min[other])&&near(wall.max[other],face.bounds.max[other])
            &&near(wall.min[2],point[2])&&near(wall.max[2],stock.max[2])
        }
        const sides=[0,1].flatMap(axis=>[face.bounds.min[axis],face.bounds.max[axis]].map(end=>mesh.faces.find(w=>flush(w.bounds,axis,end))))
        if(sides.every(w=>w)){
          const slot=Math.max(dx,dy)/Math.min(dx,dy)>3
          known.push({...base,type:slot?'slot':'pocket',label:slot?'Straight slot candidate':'Rectangular pocket candidate',axis,access:'top',
            faceIds:[face.id,...sides.map(w=>w!.id)],sizeMm:Math.min(dx,dy),depthMm:stock.max[2]-point[2],
            note:'Interior planar floor and four walls that reach the top. Corners and assembly access require review.'});continue
        }
      }
      known.push(base)
    }
  }
  return known
}
