import {useInterfaceText} from '../app/locale'
import { useEffect, useMemo, type ComponentProps } from 'react'
import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { BufferGeometry,Float32BufferAttribute,Plane,Vector3 } from 'three'
import { tools } from './cncCatalog'
import { CncToolMesh } from './CncToolMesh'
import { cursor,stockAt,type CncResults,type XYZ } from './cncEngine'
import type {Stock} from './cncGeometry'

export function ToolMesh(props: ComponentProps<typeof CncToolMesh>) {
  const previewScale = Math.min(1, 45 / props.tool.diameterMm)
  return <group scale={previewScale}><CncToolMesh {...props}/></group>
}

type Program=CncResults['optimized']
const frame=([x,y,z]:XYZ):XYZ=>[x,z,-y]
export function billetGeometry(heights:Float32Array,stock:Stock) {
  const vertices:number[]=[]
  const c=stock.cell, width=stock.width/c, depth=stock.depth/c
  const quad=(a:XYZ,b:XYZ,c:XYZ,d:XYZ)=>{for(const p of [a,b,c,a,c,d])vertices.push(...frame(p))}
  for(let y=0;y<depth;y++)for(let x=0;x<width;x++){
    const a=x*c,b=y*c, right=a+c, top=b+c,h=heights[y*width+x]
    quad([a,b,h],[right,b,h],[right,top,h],[a,top,h])
    const left=x>0?heights[y*width+x-1]:0, east=x<width-1?heights[y*width+x+1]:0
    const south=y>0?heights[(y-1)*width+x]:0, north=y<depth-1?heights[(y+1)*width+x]:0
    if(h>left)quad([a,b,left],[a,b,h],[a,top,h],[a,top,left])
    if(h>east)quad([right,b,east],[right,top,east],[right,top,h],[right,b,h])
    if(h>south)quad([a,b,south],[right,b,south],[right,b,h],[a,b,h])
    if(h>north)quad([a,top,north],[a,top,h],[right,top,h],[right,top,north])
  }
  const result=new BufferGeometry()
  result.setAttribute('position',new Float32BufferAttribute(vertices,3));result.computeVertexNormals()
  return result
}
function Billet({program,time,alpha,clip}:{program:Program;time:number;alpha:number;clip:boolean}) {
  const tick=Math.floor(time*18)/18
  const complete=time>=program.time
  const geometry=useMemo(()=>billetGeometry(stockAt(program.segments,complete?program.time:tick,program.grid),program.grid),[program,tick,complete])
  const clippingPlanes=useMemo(()=>clip?[new Plane(new Vector3(1,0,0),-program.grid.width/2)]:[],[clip,program.grid.width])
  useEffect(()=>()=>geometry.dispose(),[geometry])
  return <mesh geometry={geometry}><meshStandardMaterial color="#9faab5" roughness={.67} metalness={.22} transparent={alpha<1} opacity={alpha} clippingPlanes={clippingPlanes}/></mesh>
}

function PathLines({program,neutral=false}:{program:Program;neutral?:boolean}) {
  const geometry=useMemo(()=>{
    const lines=new BufferGeometry()
    const segments=program.segments.filter(s=>s.feed_rate_mm_min!==null)
    const color=(type:Program['segments'][number]['motion_type'])=>neutral?
      (type==='rapid'||type==='retract'?[.52,.52,.52]:[.9,.9,.9]):type==='rapid'||type==='retract'?[.38,.43,.51]:
      type==='ramp'||type==='helical interpolation'?[.9,.61,.28]:type==='plunge'?[.38,.89,.74]:[.38,.79,.93]
    lines.setAttribute('position',new Float32BufferAttribute(segments
      .flatMap(s=>[...frame(s.start_position.map((v,i)=>i===2?v+.12:v) as XYZ),...frame(s.end_position.map((v,i)=>i===2?v+.12:v) as XYZ)]),3))
    lines.setAttribute('color',new Float32BufferAttribute(segments.flatMap(s=>[...color(s.motion_type),...color(s.motion_type)]),3))
    return lines
  },[program,neutral])
  useEffect(()=>()=>geometry.dispose(),[geometry])
  return <lineSegments geometry={geometry}><lineBasicMaterial vertexColors transparent opacity={.52} depthTest={false}/></lineSegments>
}
function Magazine({program,capacity,active,next,turn,returning,neutral}:{program:Program;capacity:number;active?:string;next?:string;turn:number;returning:boolean;neutral:boolean}){
  const ids=[...new Set(program.order.map(o=>o.toolId))]
  const count=Math.min(32,capacity)
  const nextIndex=next?ids.indexOf(next):-1
  const rotation=nextIndex<0?0:Math.PI*2*nextIndex/count*turn
  return <group position={[38,2,35]} rotation={[0,rotation,0]}>
    <mesh><cylinderGeometry args={[19,19,4,32]}/><meshStandardMaterial color="#343a42" metalness={.4}/></mesh>
    {Array.from({length:count},(_,i)=>{
      const angle=i/count*Math.PI*2, tool=tools.find(t=>t.id===ids[i])
      const radius=Math.min(1.6,Math.PI*16/count*.85)
      return <group key={i} position={[Math.cos(angle)*16,2,Math.sin(angle)*16]}>
        <mesh><cylinderGeometry args={[radius,radius,2,10]}/><meshStandardMaterial color={tool&&tool.id===next?(neutral?'#d8dee6':'#75e0f0'):'#848e9b'}/></mesh>
        {tool&&(tool.id!==active||returning)&&<group position={[0,1,0]} scale={.22}><CncToolMesh tool={tool} neutral={neutral}/></group>}
      </group>
    })}
  </group>
}
export function CncViewer({program,seconds,paths,capacity,reset,alpha=1,target=false,clip=false,neutral=false}:{program:Program;seconds:number;paths:boolean;capacity:number;reset:number;alpha?:number;target?:boolean;clip?:boolean;neutral?:boolean}){
  const ui=useInterfaceText()

  const {segment,point,ratio,mountedTool}=cursor(program.segments,seconds)
  const active=tools.find(t=>t.id===mountedTool)
  const {width,depth,height}=program.grid
  const targetGeometry=useMemo(()=>target?billetGeometry(program.finalHeights,program.grid):null,[program,target])
  useEffect(()=>()=>targetGeometry?.dispose(),[targetGeometry])
  return <Canvas key={reset} dpr={[1,1.5]} camera={{position:[165,122,124],fov:41,near:1,far:900}}
    onCreated={({gl})=>{gl.localClippingEnabled=true}}
    fallback={<p className="p-4">{ui("3D preview requires WebGL. The operation timeline and calculations remain available.")}</p>}>
    <color attach="background" args={['#101114']}/><ambientLight intensity={1.65}/>
    <directionalLight position={[130,140,10]} intensity={2.2}/><OrbitControls target={[60,4,-25]} makeDefault/>
    <gridHelper args={[240,24,'#484e57','#292e34']} position={[60,-3,-20]}/>
    <mesh position={[width/2,-1.55,-depth/2]}><boxGeometry args={[width+12,3,depth+12]}/><meshStandardMaterial color="#353b44" roughness={.65}/></mesh>
    {program.fixtures.map(({min,max},i)=><mesh key={i} position={frame(min.map((v,axis)=>(v+max[axis])/2) as XYZ)}>
      <boxGeometry args={[max[0]-min[0],max[2]-min[2],max[1]-min[1]]}/>
      <meshBasicMaterial color={neutral?'#9a9da3':'#f09b64'} wireframe/>
    </mesh>)}
    <Billet program={program} time={seconds} alpha={alpha} clip={clip}/>{paths&&<PathLines program={program} neutral={neutral}/>}
    {targetGeometry&&<mesh geometry={targetGeometry} position={[0,height*.003,0]}><meshBasicMaterial color="#a1cbe6" wireframe transparent opacity={.12}/></mesh>}
    <Magazine program={program} capacity={capacity} active={active?.id} next={segment.nextTool} turn={segment.phase==='Index magazine'?ratio:1} returning={segment.phase==='Return previous tool'&&ratio>.75} neutral={neutral}/>
    <group position={frame(point)}>{active&&<CncToolMesh tool={active} neutral={neutral}/>}</group>
  </Canvas>
}
