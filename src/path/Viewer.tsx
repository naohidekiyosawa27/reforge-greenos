import {Canvas} from '@react-three/fiber'
import {OrbitControls,Edges} from '@react-three/drei'
import * as T from 'three'
import {LatheSpindle,TurningTool} from './LatheView'
import type {Recipe,Solid} from './library'
import {useMemo,useEffect} from 'react'
import {current,demo,type P,type Move,type Mode} from './engine'
import type {inspectSetupMotion} from '../setup/setupMotion'
import {Chassis,Housing} from './Workpieces'
import {frameScale} from './parts'
const xyz=([x,y,z]:P):P=>[x,z,-y]
function Block({p,size,color}:{p:P,size:P,color:string}){return <mesh position={p}><boxGeometry args={size}/><meshStandardMaterial color={color} metalness={.4} roughness={.55}/><Edges color="#606163" threshold={18}/></mesh>}
function Plate({mode}:{mode:Mode}){const shape=useMemo(()=>{const s=new T.Shape();s.moveTo(-72,-35);s.lineTo(-69,-38);s.lineTo(69,-38);s.lineTo(72,-35);s.lineTo(72,35);s.lineTo(69,38);s.lineTo(-69,38);s.lineTo(-72,35);s.closePath()
 for(const x of [-65,65])for(const y of [-31,31]){const hole=new T.Path();hole.absarc(x,y,2.2,0,2*Math.PI,true);s.holes.push(hole)}
 if(mode!=='Welding')for(const op of demo(mode)){const h=new T.Path(),points=op.points;h.moveTo(points[0][0],points[0][1]);for(const p of points.slice(1)){h.lineTo(p[0],p[1]);if(p[0]===points[0][0]&&p[1]===points[0][1])break}s.holes.push(h)}return s},[mode])
 return <><mesh rotation={[-Math.PI/2,0,0]} position={[0,-4,0]}><extrudeGeometry args={[shape,{depth:4,bevelEnabled:true,bevelSegments:1,steps:1,bevelSize:.35,bevelThickness:.35}]}/><meshStandardMaterial color="#67707a" metalness={.56} roughness={.5}/><Edges color="#b7b8ba" threshold={22}/></mesh>
 <Block p={[0,-5,0]} size={[146,2,78]} color="#4c4d4f"/>{[-62,62].map(x=><group key={x}>{[-1,1].map(s=><group key={s}><Block p={[x,-4,s*40]} size={[15,7,9]} color="#4c4d4f"/><Block p={[x,-.1,s*39]} size={[13,2,10]} color="#717274"/><mesh position={[x,1,s*41]}><cylinderGeometry args={[2.4,2.4,2,6]}/><meshStandardMaterial color="#2b2c2e"/></mesh></group>)}</group>)}</>}
function LibrarySolid({solid}:{solid:Solid}){
 const shape=useMemo(()=>{
  const points=(loop:[number,number][])=>loop.map(([x,y])=>new T.Vector2(x,y))
  const outline=new T.Shape(points(solid.outline))
  outline.holes=solid.holes.map(loop=>new T.Path(points(loop)))
  return outline
 },[solid])
 const options=useMemo(()=>({depth:solid.height,bevelEnabled:false}),[solid])
 return <mesh rotation={[-Math.PI/2,0,0]} position={[0,solid.base,0]}><extrudeGeometry args={[shape,options]}/><meshStandardMaterial color="#87919a" metalness={.5} roughness={.45}/><Edges color="#b6bdc3" threshold={24}/></mesh>
}
function Paths({moves,travel}:{moves:Move[],travel:boolean}){return <>{(travel?[true,false]:[true]).map(work=><PathLines key={String(work)} work={work} moves={moves}/>)}</>}
function PathLines({work,moves}:{work:boolean,moves:Move[]}){const obj=useMemo(()=>{const pts=moves.filter(m=>m.work===work).flatMap(m=>[new T.Vector3(...xyz(m.a)),new T.Vector3(...xyz(m.b))]);const l=new T.LineSegments(new T.BufferGeometry().setFromPoints(pts),work?new T.LineBasicMaterial({color:'#ffffff'}):new T.LineDashedMaterial({color:'#abb1bc',dashSize:2.1,gapSize:1.6}));l.computeLineDistances();return l},[moves,work]);useEffect(()=>()=>{obj.geometry.dispose();obj.material.dispose()},[obj]);return <primitive object={obj}/>}
export default function Viewer({mode,moves,t,reset,recipe,travel=true,hits}: {
 recipe?:Recipe; mode:Mode; moves:Move[]; t:number; reset:number; travel?:boolean;
 hits?:ReturnType<typeof inspectSetupMotion>['hits'];
}){
 const state=current(moves,t)
 const scale=recipe?.scale??(mode==='Welding'?frameScale:1)
 const p=xyz(state.point).map(n=>n*scale) as P
 const target=recipe?.viewTarget??[0,0,0]
 const floor=recipe?.profile?-37:recipe?Math.min(...recipe.solids.map(s=>s.base))*scale-.5:-7
 return <Canvas key={reset} orthographic camera={{position:[112+target[0],125+target[1],155+target[2]],zoom:3,near:.1,far:1100}}
   dpr={[1,1.5]} onCreated={({camera,size})=>{
    (camera as T.OrthographicCamera).zoom=Math.min(size.width/185,size.height/112)
    camera.updateProjectionMatrix()
   }}>
   <color attach="background" args={['#111316']}/><hemisphereLight args={['#f3f7ff','#595f69',1.8]}/>
   <directionalLight position={[-80,150,60]} intensity={2.5}/><directionalLight position={[40,55,-110]} intensity={1.3}/>
   <gridHelper args={[800,80,'#37383a','#28292b']} position={[0,floor,0]}/>
   {mode==='Laser'&&!recipe&&<SlatBed/>}
   <group scale={scale}>
    {recipe?.profile?<LatheSpindle profile={recipe.profile} time={Math.min(t,moves.at(-1)!.t1)}/>
      :recipe?recipe.solids.map((solid,i)=><LibrarySolid key={recipe.id+i} solid={solid}/>)
      :mode==='Laser'?<Plate mode={mode}/>:mode==='Milling'?<Housing/>:<Chassis/>}
    {recipe?.keepOutVolumes?.map(({min,max},i)=><mesh key={i} position={xyz(min.map((v,k)=>(v+max[k])/2) as P)}>
     <boxGeometry args={[max[0]-min[0],max[2]-min[2],max[1]-min[1]]}/>
     <meshBasicMaterial color="#ed9252" transparent opacity={.23} depthWrite={false}/>
    </mesh>)}
    <Paths moves={moves} travel={travel}/>
   </group>
   {hits?.slice(0,10).map(hit=>{
    const move=moves[hit.segment-1]
    if(!move)return null
    const fraction=move.t1===move.t0?0:(hit.seconds-move.t0)/(move.t1-move.t0)
    const spot=xyz(move.a.map((v,k)=>v+(move.b[k]-v)*fraction) as P).map(n=>n*scale) as P
    return <mesh key={hit.segment} position={spot} renderOrder={6}>
     <sphereGeometry args={[1.2,14,10]}/><meshBasicMaterial color="#ff6b49" depthTest={false}/>
    </mesh>
   })}
   <group position={p}>{mode==='Lathe'?<TurningTool/>:mode==='Welding'?<Torch active={state.work&&!state.done}/>
    :mode==='Laser'?<LaserHead active={state.work&&!state.done}/>:<MillHead/>}</group>
   <OrbitControls target={recipe?.viewTarget} makeDefault enablePan={false} minZoom={.5} maxZoom={14} maxPolarAngle={Math.PI*.49}/>
 </Canvas>
}

function SlatBed(){
 return <group>
  {Array.from({length:17},(_,i)=><Block key={i} p={[(i-8)*9.9,-6.2,0]} size={[.9,2.5,94]} color="#323841"/>)}
  {[-47,47].map(z=><Block key={z} p={[0,-7.4,z]} size={[170,3.5,3.4]} color="#646d76"/>)}
 </group>
}

function ToolCylinder({y,top,bottom,height,color}:{y:number;top:number;bottom:number;height:number;color:string}){
 return <mesh position={[0,y,0]}><cylinderGeometry args={[top,bottom,height,24]}/>
  <meshStandardMaterial color={color} metalness={.65} roughness={.32}/></mesh>
}

function MillHead(){
 return <>
  <ToolCylinder y={3.75} top={1.25} bottom={1.25} height={7.5} color="#d9e0e8"/>
  <ToolCylinder y={10} top={3.3} bottom={1.75} height={5} color="#9ea8b1"/>
  <ToolCylinder y={13.7} top={4.5} bottom={4.5} height={2.4} color="#c7cdd3"/>
  <ToolCylinder y={19} top={5} bottom={4.5} height={8.2} color="#555f69"/>
 </>
}

function LaserHead({active}:{active:boolean}){
 return <>
  <ToolCylinder y={3.2} top={2.45} bottom={.65} height={4.4} color="#a79376"/>
  <ToolCylinder y={6.2} top={3.1} bottom={3.1} height={1.6} color="#c4cbd2"/>
  <ToolCylinder y={9} top={3.25} bottom={3.25} height={4} color="#798590"/>
  <Block p={[0,15,0]} size={[9,8,8]} color="#4b545f"/>
  <Block p={[0,19,0]} size={[10.5,1.1,9]} color="#9ca7b1"/>
  {active&&<mesh position={[0,.52,0]}><cylinderGeometry args={[.11,.09,1,8]}/><meshBasicMaterial color="#f9dfad"/></mesh>}
 </>
}

function Torch({active}:{active:boolean}){
 return <group><group rotation={[0,0,-.45]}><mesh position={[0,1.8,0]}><cylinderGeometry args={[.9,.42,3.6,14]}/><meshStandardMaterial color="#c9ad96" metalness={.7} roughness={.3}/></mesh><mesh position={[0,5.5,0]}><cylinderGeometry args={[.68,.72,4,12]}/><meshStandardMaterial color="#979ea6"/></mesh><mesh position={[0,9.8,0]}><cylinderGeometry args={[1.9,1.25,4.8,12]}/><meshStandardMaterial color="#464d57"/></mesh></group>{active&&<mesh><sphereGeometry args={[.75,12,8]}/><meshBasicMaterial color="#dbf2ff"/></mesh>}</group>
}
