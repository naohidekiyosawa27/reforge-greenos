import {useInterfaceText} from './locale'
import {useEffect,useMemo,useState} from 'react'
import {Canvas,type ThreeEvent} from '@react-three/fiber'
import {Edges,Line,OrbitControls} from '@react-three/drei'
import {BufferAttribute,BufferGeometry,Plane,Vector3} from 'three'
import {BoxSelect,RotateCcw,Scissors} from 'lucide-react'
import type {CADFace,CADMesh,CADModel,Feature,Vec3} from './designContracts'
import type {DatumHighlight} from './designDatumReview'
import {dimensions,mid} from './designEngine'

function ShapedMesh({mesh,selection,datums,gdtSelection,clip,onPick}:{mesh:CADMesh;selection:Set<string>;datums:DatumHighlight[];
  gdtSelection:boolean;clip:Plane[];onPick:(face:CADFace|undefined,meshId:string)=>void}){
  const body=useMemo(()=>{
    const g=new BufferGeometry()
    g.setAttribute('position',new BufferAttribute(mesh.positions,3));g.setIndex(new BufferAttribute(mesh.indices,1));g.computeVertexNormals()
    return g
  },[mesh])
  const highlights=useMemo(()=>{
    const handled=new Set<string>()
    const groups=[...datums.map(d=>({key:d.label,color:d.color,ids:d.faceIds})),{key:'selection',color:gdtSelection?'#52d9a7':undefined,ids:[...selection]}]
    return groups.flatMap(({key,color,ids})=>{
      const chosen=mesh.faces.filter(f=>ids.includes(f.id)&&!handled.has(f.id))
      if(!chosen.length)return []
      chosen.forEach(face=>handled.add(face.id))
      const geometry=new BufferGeometry()
      geometry.setAttribute('position',body.getAttribute('position'));geometry.setAttribute('normal',body.getAttribute('normal'))
      geometry.setIndex(new BufferAttribute(Uint32Array.from(chosen.flatMap(f=>Array.from(mesh.indices.subarray(f.first*3,(f.last+1)*3)))),1))
      return [{key,color,geometry}]
    })
  },[body,mesh,selection,datums,gdtSelection])
  useEffect(()=>()=>body.dispose(),[body])
  useEffect(()=>()=>highlights.forEach(h=>h.geometry.dispose()),[highlights])
  function pick(e:ThreeEvent<MouseEvent>){
    if(e.delta>5||clip.some(plane=>plane.distanceToPoint(e.point)<0))return
    e.stopPropagation()
    onPick(mesh.faces.find(f=>typeof e.faceIndex==='number'&&e.faceIndex>=f.first&&e.faceIndex<=f.last),mesh.id)
  }
  return <group><mesh geometry={body} onClick={pick}>
    <meshStandardMaterial color="#92969d" metalness={.27} roughness={.44} clippingPlanes={clip}/>
  </mesh>{highlights.map(({key,color,geometry})=><mesh key={key} geometry={geometry}>
    {color?<meshBasicMaterial color={color} toneMapped={false}
      polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-2} clippingPlanes={clip}/>
      :<meshStandardMaterial color="#f2f3f5" emissive="#44464b" metalness={.16} roughness={.5}
        polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-2} clippingPlanes={clip}/>}
  </mesh>)}</group>
}

export function DesignCad({model,selection,datums,focusedDatum,datumOverview,alphaFace,gdtSelection=false,features,onPick}:{model:CADModel|null;selection:Set<string>;datums:DatumHighlight[];focusedDatum:string;
  datumOverview:boolean;alphaFace?:string;gdtSelection?:boolean;features:Feature[];onPick:(face:CADFace|undefined,meshId:string)=>void}){
  const ui=useInterfaceText()

  const [showBounds,B]=useState(true),[section,S]=useState(false),[offset,O]=useState(.5),[axis,A]=useState<0|1|2>(0)
  const [component,C]=useState(''),[reset,R]=useState(0)
  const size=model?dimensions(model.bounds):[1,1,1] as Vec3
  const ctr=model?mid(model.bounds):[0,0,0] as Vec3
  const max=Math.max(1,...size)
  const selectedKey=[...new Set([...selection,...datums.flatMap(d=>d.faceIds)])].sort().join(',')
  const clip=useMemo(()=>{
    if(!section||!model)return []
    const a=new Vector3().setComponent(axis,1)
    const limit=model.bounds.min[axis]+(model.bounds.max[axis]-model.bounds.min[axis])*offset
    return [new Plane(a,-limit)]
  },[section,axis,offset,model])
  useEffect(()=>{C('');S(false);O(.5);R(v=>v+1)},[model])
  useEffect(()=>{
    if(selectedKey)C(current=>current&&selectedKey.split(',').some(id=>!id.startsWith(current+'-'))?'':current)
  },[selectedKey])
  if(!model)return <div className="di-empty">{ui("Load STEP for selectable B-rep face groups, or STL for mesh review.")}</div>
  const available=model.meshes.filter(m=>!component||m.id===component)
  const datum=datums.find(d=>d.label===focusedDatum)
  const focusId=(datum?.viewDirection?datum.faceIds[0]:undefined)??alphaFace
  const focusMesh=focusId?model.meshes.find(mesh=>mesh.faces.some(f=>f.id===focusId)):undefined
  const face=focusMesh?.faces.find(f=>f.id===focusId)
  const target=face?mid(face.bounds):ctr
  let position:Vec3=[ctr[0]+max*1.45,ctr[1]-max*1.35,ctr[2]+max*1.2]
  let up:Vec3=[0,0,1]
  let previewDirection=datum?.viewDirection??((datumOverview||!gdtSelection)?datums.find(d=>d.viewDirection)?.viewDirection:undefined)
  if(!previewDirection&&alphaFace&&face&&focusMesh){
    const mesh=focusMesh,triangle=face.first*3
    const point=(i:number)=>new Vector3().fromArray(mesh.positions,mesh.indices[triangle+i]*3)
    const normal=point(1).sub(point(0)).cross(point(2).sub(point(0)))
    if(normal.lengthSq()>0)previewDirection=normal.normalize().toArray()
  }
  if(previewDirection){
    const direction=new Vector3(...previewDirection)
    up=Math.abs(direction.z)>.85?[0,1,0]:[0,0,1]
    const side=new Vector3(...up).cross(direction).normalize()
    const distance=face?Math.max(.16*max,Math.max(...dimensions(face.bounds))*2.2):max*2.15
    position=new Vector3(...target).addScaledVector(direction,distance).addScaledVector(side,(face ? .13 : .28)*distance).toArray()
  }
  return <>
    <div className="di-view-toolbar">
      <button className="compact" onClick={()=>R(reset+1)}><RotateCcw size={14}/> {ui("Reset view")}</button>
      <button className="compact" aria-pressed={showBounds} onClick={()=>B(!showBounds)}><BoxSelect size={14}/> {ui("Bounds")}</button>
      <button className="compact" aria-pressed={section} onClick={()=>S(!section)}><Scissors size={14}/> {ui("Section")}</button>
      {model.meshes.length>1&&<select aria-label={ui("Isolate component")} value={component} onChange={e=>C(e.target.value)}>
        <option value="">{ui("All components")}</option>{model.meshes.map(m=><option key={m.id} value={m.id}>{m.id} · {m.name}</option>)}</select>}
      {section&&<><select aria-label={ui("Section axis")} value={axis} onChange={e=>A(Number(e.target.value) as 0|1|2)}>
        <option value={0}>X</option><option value={1}>Y</option><option value={2}>Z</option></select>
        <input type="range" aria-label={ui("Section position")} min={0} max={1} step={.01} value={offset} onChange={e=>O(Number(e.target.value))}/></>}
    </div>
    <div className="di-cad-viewport" role="region" aria-label={ui("3D design model")} data-highlighted-faces={selectedKey}
      data-datum-faces={JSON.stringify(Object.fromEntries(datums.map(d=>[d.label,d.faceIds])))}>
      <Canvas key={`${reset}:${face?.id??(previewDirection?'datums':'default')}`} frameloop="demand" dpr={[1,1.4]} camera={{position,up,near:max*.004,far:max*20,fov:38}}
        onCreated={({gl})=>{gl.localClippingEnabled=true}} fallback={<div className="di-empty">{ui("WebGL unavailable. Inspect model features and face IDs below.")}</div>}>
        <color attach="background" args={['#101114']}/><ambientLight intensity={1.4}/><directionalLight position={[max,-max,2*max]} intensity={2.7}/>
        <directionalLight position={[-max,max,max]} intensity={.85}/>
        <OrbitControls target={target} maxDistance={max*6} minDistance={max*.12} makeDefault/>
        {available.map(mesh=><ShapedMesh key={mesh.id} mesh={mesh} selection={selection} datums={datums} gdtSelection={gdtSelection||!!alphaFace} clip={clip} onPick={onPick}/>)}
        {!section&&features.map(f=>f.seamMm&&(!component||component===f.instanceId)?
          <Line key={f.id} points={f.seamMm} color="#f1f1f3" lineWidth={2.5}/>:null)}
        {showBounds&&<mesh position={ctr}><boxGeometry args={size}/><meshBasicMaterial visible={false}/><Edges color="#676b72"/></mesh>}
        {(!previewDirection||previewDirection[2]>=-.55)&&
          <gridHelper args={[max*1.8,16,'#44474c','#292c30']} position={[ctr[0],ctr[1],model.bounds.min[2]-max*.03]} rotation={[Math.PI/2,0,0]}/>}
        <axesHelper args={[max*.23]} position={model.bounds.min} onUpdate={axis=>axis.setColors('#9da1a7','#71757c','#e2e4e8')}/>
      </Canvas>
      <span className="di-viewport-label">XYZ · mm · {model.kind}</span>
    </div>
    <div className="di-view-footer">
      <span>{ui("Tessellated extent ·")} {size.map(n=>n.toFixed(2)).join(' × ')} mm</span>
      <span>{model.meshes.reduce((n,m)=>n+m.faces.length,0)} {ui("source-face groups ·")} {model.meshes.length} {ui("mesh instances")}</span>
    </div>
  </>
}
