import {useEffect, useMemo} from 'react'
import * as THREE from 'three'
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {sectionPoint, type FixturePreset, type FixtureSolid} from './fixtureCatalog'

type Point2 = FixtureSolid['outline'][number]

function solidGeometry(solid: FixtureSolid) {
  const points = (loop: Point2[]) => loop.map(([x,y]) => new THREE.Vector2(x,y))
  const shape = new THREE.Shape(points(solid.outline))
  shape.holes = solid.holes.map(loop => new THREE.Path(points(loop)))
  const geometry = new THREE.ExtrudeGeometry(shape,{depth:solid.to-solid.from,bevelEnabled:false,steps:1})
  geometry.translate(0,0,solid.from)
  // Cyclic basis permutations keep the recipe's section axes and winding.
  if(solid.axis===0) geometry.applyMatrix4(new THREE.Matrix4().set(0,0,1,0, 1,0,0,0, 0,1,0,0, 0,0,0,1))
  if(solid.axis===1) geometry.applyMatrix4(new THREE.Matrix4().set(0,1,0,0, 0,0,1,0, 1,0,0,0, 0,0,0,1))
  return geometry
}

function rectangle(x0:number,y0:number,x1:number,y1:number):Point2[] {
  return [[x0,y0],[x1,y0],[x1,y1],[x0,y1]]
}

function perimeter(solid: FixtureSolid) {
  const bounds = new THREE.Box3()
  for(const uv of solid.outline) {
    bounds.expandByPoint(new THREE.Vector3(...sectionPoint(solid.axis,uv,solid.from)))
    bounds.expandByPoint(new THREE.Vector3(...sectionPoint(solid.axis,uv,solid.to)))
  }
  return bounds
}

/** Surface markings stay coplanar with recipe faces, including on resized fixtures. */
function surfaceDetails(preset: FixturePreset) {
  const vertices: number[] = [], colors: number[] = []
  const dark = new THREE.Color('#363d42'), light = new THREE.Color('#a6adb0'), socket = new THREE.Color('#1b2024')
  function face(axis: FixtureSolid['axis'], depth:number, loop:Point2[], color:THREE.Color) {
    for(let i=1;i<loop.length-1;i++) {
      for(const point of [loop[0],loop[i],loop[i+1]]) {
        vertices.push(...sectionPoint(axis,point,depth))
        colors.push(color.r,color.g,color.b)
      }
    }
  }
  function fastener(z:number,x:number,y:number,rx:number,ry:number) {
    const ring = (scale:number,count:number):Point2[] => Array.from({length:count},(_,i)=>{
      const angle = 2*Math.PI*i/count
      return [x+rx*scale*Math.cos(angle),y+ry*scale*Math.sin(angle)]
    })
    const outer=ring(1,12), bevel=ring(.76,12), hex=ring(.39,6)
    const inner=hex.flatMap(([x,y],i):Point2[]=>{
      const [nextX,nextY]=hex[(i+1)%hex.length]
      return [[x,y],[(x+nextX)/2,(y+nextY)/2]]
    })
    for(let i=0;i<outer.length;i++) {
      const j=(i+1)%outer.length
      face(2,z,[outer[i],outer[j],bevel[j],bevel[i]],dark)
      face(2,z,[bevel[i],bevel[j],inner[j],inner[i]],light)
    }
    face(2,z,hex,socket)
  }

  const solids = preset.primitiveRecipe
  if(/^C0[1-3]$/.test(preset.id)) {
    const jaws = solids.slice(1).map(perimeter)
    for(const {min,max} of jaws) {
      const w=max.x-min.x, d=max.y-min.y, h=max.z-min.z
      for(const offset of [.25,.75]) fastener(max.z,min.x+w*.5,min.y+d*offset,w*.21,d*.045)
      for(const side of [min.x,max.x]) {
        for(const height of [.52,.65,.78,.91]) {
          const z=min.z+h*height
          face(0,side,rectangle(min.y+d*.06,z,max.y-d*.06,z+h*.022),dark)
        }
      }
    }
    for(let i=1;i<jaws.length;i++) {
      const a=jaws[i-1].max, b=jaws[i].min, w=b.x-a.x, d=a.y-b.y
      for(const offset of [.28,.72]) {
        const y=b.y+d*offset
        face(2,b.z,rectangle(a.x+w*.045,y-d*.039,b.x-w*.045,y+d*.039),dark)
        face(2,b.z,rectangle(a.x+w*.045,y+d*.039,b.x-w*.045,y+d*.051),light)
      }
    }
  } else if(/^(?:C20|W0[4-6]|W1[2-7]|L0[67])$/.test(preset.id)) {
    const [{min,max},...uprights] = solids.map(perimeter)
    const w=max.x-min.x, d=max.y-min.y
    const rx=w*.035, ry=d*.047
    for(const u of [.12,.5,.88]) for(const v of [.15,.85]) {
      const x=min.x+w*u, y=min.y+d*v
      const covered = uprights.some(part => x+rx>part.min.x && x-rx<part.max.x && y+ry>part.min.y && y-ry<part.max.y)
      if(!covered) fastener(max.z,x,y,rx,ry)
    }
  } else if(/^L0[1-3]$/.test(preset.id)) {
    for(const solid of solids.slice(1)) {
      const {min,max} = perimeter(solid)
      const d=max.y-min.y, h=max.z-min.z
      const band=rectangle(min.y+d*.025,max.z-h*.19,max.y-d*.025,max.z-h*.15)
      face(0,min.x,band,light)
      face(0,max.x,band,light)
    }
  }

  if(!vertices.length) return null
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3))
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3))
  return geometry
}

export function buildSetupFixtureGeometry(preset: FixturePreset) {
  const body:THREE.BufferGeometry[] = [], machined:THREE.BufferGeometry[] = [], edges:THREE.BufferGeometry[] = []
  const slatBed = /^L0[1-3]$/.test(preset.id)
  const slatSegment = /^L0[459]$/.test(preset.id)
  for(const [i,solid] of preset.primitiveRecipe.entries()) {
    const geometry = solidGeometry(solid)
    const isBlade = (slatBed && i>0) || slatSegment
    const finished = solid.finish==='detail' || isBlade
    const color = new THREE.Color(isBlade?'#899295':finished?'#aeb6ba':'#747d84')
    const normals = geometry.getAttribute('normal')
    const shading = new Float32Array(normals.count*3)
    for(let vertex=0;vertex<normals.count;vertex++) {
      const up = normals.getZ(vertex)
      const tone = 1+Math.max(0,up)*.28+Math.min(0,up)*.12
      shading[vertex*3]=color.r*tone
      shading[vertex*3+1]=color.g*tone
      shading[vertex*3+2]=color.b*tone
    }
    geometry.setAttribute('color',new THREE.BufferAttribute(shading,3))
    const batch = finished?machined:body
    batch.push(geometry)
    const outline = new THREE.EdgesGeometry(geometry,32)
    if(outline.getAttribute('position').count) edges.push(outline)
    else outline.dispose()
  }
  function batch(parts:THREE.BufferGeometry[]) {
    const geometry = parts.length ? mergeGeometries(parts) : null
    parts.forEach(part=>part.dispose())
    return geometry
  }
  return {body:batch(body),machined:batch(machined),edges:batch(edges),markings:surfaceDetails(preset)}
}

const ignoreRaycast = () => {}

export function SetupFixtureMesh({preset}:{preset:FixturePreset}) {
  const geometry = useMemo(()=>buildSetupFixtureGeometry(preset),[preset])
  useEffect(()=>()=>Object.values(geometry).forEach(part=>part?.dispose()),[geometry])
  return <>
    {geometry.body&&<mesh geometry={geometry.body}>
      <meshStandardMaterial vertexColors metalness={.36} roughness={.54} polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1}/>
    </mesh>}
    {geometry.machined&&<mesh geometry={geometry.machined}>
      <meshStandardMaterial vertexColors metalness={.48} roughness={.37} polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1}/>
    </mesh>}
    {geometry.edges&&<lineSegments geometry={geometry.edges} raycast={ignoreRaycast} renderOrder={1}>
      <lineBasicMaterial color="#292f34" transparent opacity={.65} depthWrite={false}/>
    </lineSegments>}
    {geometry.markings&&<mesh geometry={geometry.markings} raycast={ignoreRaycast} renderOrder={1}>
      <meshBasicMaterial vertexColors side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} depthWrite={false}/>
    </mesh>}
  </>
}
