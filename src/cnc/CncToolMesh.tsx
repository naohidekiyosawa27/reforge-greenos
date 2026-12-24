import { memo, useEffect, useMemo } from 'react'
import { BufferGeometry, ExtrudeGeometry, Float32BufferAttribute, Shape, Vector2 } from 'three'
import type { CuttingTool } from './cncCatalog'

type Ring = [height: number, radius: number]
type Point = [x: number, y: number]
type CutterProfile = {
  rings: Ring[]
  grooveDepth: number
  twist?: number
  fluteEnd?: number
  phaseOffset?: number
  serrationPitch?: number
  thread?: { pitch: number; helical: boolean }
}

const TAU = Math.PI * 2
const clamp = (value: number) => Math.max(0, Math.min(1, value))
const fraction = (value: number) => value - Math.floor(value)
const smooth = (value: number) => {
  const t = clamp(value)
  return t * t * (3 - 2 * t)
}
const radians = (degrees: number) => degrees * Math.PI / 180

function rotaryProfile(tool: CuttingTool): CutterProfile {
  const r = tool.diameterMm / 2
  const h = Math.min(20, tool.fluteMm)
  const twist = (degrees: number) => h * Math.tan(radians(degrees)) / r
  const endMill: CutterProfile = { rings: [[0, r], [h, r]], grooveDepth: .42, twist: twist(32) }

  switch (tool.name) {
    case 'Roughing end mill':
      return { ...endMill, grooveDepth: .48, serrationPitch: r * .40 }
    case 'Bull nose': {
      const corner = tool.cornerRadiusMm
      const nose: Ring[] = Array.from({ length: 7 }, (_, index) => {
        const angle = index * Math.PI / 12
        return [corner * (1 - Math.cos(angle)), r - corner + corner * Math.sin(angle)]
      })
      return { ...endMill, rings: [...nose, [h, r]] }
    }
    case 'Barrel cutter':
      return { ...endMill, rings: Array.from({ length: 13 }, (_, index) => {
        const t = index / 12
        return [t * h, r * (.55 + .45 * Math.sin(Math.PI * t))]
      }) }
    case 'Lollipop cutter': {
      const neck = r * .40
      const lastAngle = Math.PI - Math.asin(neck / r)
      const head: Ring[] = Array.from({ length: 19 }, (_, index) => {
        const angle = index * lastAngle / 18
        return [r * (1 - Math.cos(angle)), r * Math.sin(angle)]
      })
      return { ...endMill, rings: [...head, [h, neck]], twist: 1.6, fluteEnd: head.at(-1)![0] }
    }
    case 'Spot drill':
      return { rings: [[0, 0], [r, r], [r * 2.1, r]], grooveDepth: .42, twist: .2 }
    case 'Step drill':
      return { rings: [[0, 0], [r * .24, r * .42], [h * .26, r * .42], [h * .34, r * .70],
        [h * .51, r * .70], [h * .59, r], [h * .79, r], [h, r * .72]], grooveDepth: .39, twist: .9 }
    case 'Gun drill':
      return { rings: [[0, 0], [r * .32, r], [h, r]], grooveDepth: .75, phaseOffset: .02 }
    case 'Counterbore':
      return { rings: [[0, r * .29], [h * .20, r * .29], [h * .20 + .08, r],
        [h * .72, r], [h, r * .58]], grooveDepth: .41, twist: .65 }
    case 'Reamer':
      return { ...endMill, rings: [[0, r * .77], [r * .6, r], [h, r]], grooveDepth: .21, twist: .28 }
    case 'Countersink':
    case 'Chamfer mill':
    case 'V-bit': {
      const tipRadius = tool.name === 'V-bit' ? 0 : r * .21
      const shoulder = (r - tipRadius) / Math.tan(radians(tool.taperAngleDeg ?? 45))
      const top = Math.min(h, shoulder + r * .65)
      return { rings: [[0, tipRadius], [shoulder, r], [top, r]], grooveDepth: .36, twist: .35 }
    }
    case 'T-slot cutter': {
      const rim = h * .26
      return { rings: [[0, r * .96], [.35, r], [rim - .35, r], [rim, r * .94],
        [rim + .45, r * .40], [h, r * .40]], grooveDepth: .43, fluteEnd: rim + .45 }
    }
    case 'Dovetail cutter': {
      const neck = r * .48
      const taper = (r - neck) / Math.tan(radians(tool.taperAngleDeg ?? 30))
      return { rings: [[0, r], [taper, neck], [h, neck]], grooveDepth: .40, twist: .35, fluteEnd: taper }
    }
    case 'Thread mill':
      return { ...endMill, grooveDepth: .43, twist: .85, thread: { pitch: r * .36, helical: false } }
  }

  switch (tool.shape) {
    case 'drill': {
      const point = r / Math.tan(radians(59))
      return { rings: [[0, 0], [point, r], [h + point, r]], grooveDepth: .55, twist: twist(29) }
    }
    case 'ball': {
      const nose: Ring[] = Array.from({ length: 13 }, (_, index) => {
        const angle = index * Math.PI / 24
        return [r * (1 - Math.cos(angle)), r * Math.sin(angle)]
      })
      return { ...endMill, rings: [...nose, [h + r, r]] }
    }
    case 'tap': {
      const pitch = tool.diameterMm / 6
      const spiral = tool.name === 'Spiral-flute tap'
      const point = tool.name === 'Spiral-point tap'
      const lead = Math.min(h * .45, pitch * (spiral ? 2 : point ? 4 : 3))
      return { rings: [[0, r * .68], [lead, r], [h, r]], grooveDepth: .43,
        twist: spiral ? twist(31) : point ? -.55 : 0, thread: { pitch, helical: true } }
    }
    case 'taper': {
      const tip = Math.max(r * .23, r - h * Math.tan(radians(tool.taperAngleDeg ?? 5)))
      return { ...endMill, rings: [[0, tip], [h, r]] }
    }
    default:
      return endMill
  }
}

// Sweep the machined cross-section up the Y axis. The first ring is the tool tip.
function makeCutterGeometry({ rings, grooveDepth, twist = 0, fluteEnd, phaseOffset = .15,
  serrationPitch, thread }: CutterProfile, flutes: number) {
  const positions: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const sides = flutes * Math.max(24, Math.ceil(72 / flutes))
  const length = rings.at(-1)![0]
  const end = fluteEnd ?? length
  const runout = Math.min(end * .22, rings.at(-1)![1] * 1.15)
  const pitch = thread?.pitch ?? serrationPitch
  const step = Math.min(length / 54, pitch ? pitch / 16 : Infinity)
  const sections: Ring[] = [rings[0]]

  for (let i = 1; i < rings.length; i++) {
    const [y0, r0] = rings[i - 1]
    const [y1, r1] = rings[i]
    const count = Math.ceil((y1 - y0) / step)
    for (let j = 1; j <= count; j++) {
      const t = j / count
      sections.push([y0 + (y1 - y0) * t, r0 + (r1 - r0) * t])
    }
  }

  sections.forEach(([y, radius], row) => {
    const fluteStrength = smooth((end - y) / runout)
    for (let i = 0; i < sides; i++) {
      const angle = TAU * i / sides
      const phase = fraction((angle - twist * y / length) * flutes / TAU + phaseOffset)
      const groove = fluteStrength * smooth(phase / .12) * (1 - smooth((phase - .12) / .34))
      let toothRelief = 0
      if (thread) {
        const turn = thread.helical ? angle / TAU : 0
        const crest = Math.abs(fraction(y / thread.pitch - turn) - .5)
        toothRelief = .19 * clamp((crest - .06) / .30)
      } else if (serrationPitch) {
        toothRelief = .14 * smooth((fraction(y / serrationPitch + .15 * Math.cos(angle * 2)) - .52) / .23)
      }
      const relief = Math.max(groove * grooveDepth, toothRelief)
      const cutRadius = radius * (1 - relief)
      const sheen = .95 - .62 * groove - 1.2 * toothRelief * (1 - groove)
      positions.push(Math.cos(angle) * cutRadius, y, Math.sin(angle) * cutRadius)
      colors.push(sheen, sheen, sheen)

      if (row === 0) continue
      const next = (i + 1) % sides
      const lower = (row - 1) * sides
      const upper = row * sides
      if (radius > 0) indices.push(lower + i, upper + i, upper + next)
      if (sections[row - 1][1] > 0) indices.push(lower + i, upper + next, lower + next)
    }
  })

  const cap = (row: number, upper: boolean) => {
    const [y, radius] = sections[row]
    if (radius === 0) return
    const center = positions.length / 3
    positions.push(0, y, 0)
    colors.push(.71, .71, .71)
    // Separate the rim vertices so a flat cutting face keeps its hard edge.
    const start = row * sides * 3
    positions.push(...positions.slice(start, start + sides * 3))
    colors.push(...colors.slice(start, start + sides * 3))
    for (let i = 0; i < sides; i++) {
      const a = center + 1 + i
      const b = center + 1 + (i + 1) % sides
      if (upper) indices.push(center, b, a)
      else indices.push(center, a, b)
    }
  }
  cap(0, false)
  cap(sections.length - 1, true)

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function Cutter({ profile, flutes, color }: { profile: CutterProfile; flutes: number; color: string }) {
  const geometry = useMemo(() => makeCutterGeometry(profile, flutes), [profile, flutes])
  useEffect(() => () => geometry.dispose(), [geometry])
  return <mesh geometry={geometry}>
    <meshStandardMaterial color={color} vertexColors metalness={.44} roughness={.40}/>
  </mesh>
}

function Holder({ tool, y, steel, body }: { tool: CuttingTool; y: number; steel: string; body: string }) {
  const shank = tool.shankMm / 2
  const radius = Math.min(tool.envelope.holderRadiusMm, shank + 6)
  const shankProfile = useMemo(() => [[0, 0], [shank * .93, 0], [shank, .55], [shank, 7.6],
    [shank * .9, 8], [0, 8]].map(([x, y]) => new Vector2(x, y)), [shank])
  const holderProfile = useMemo(() => [[0, 7.7], [shank * .90, 7.7], [radius * .86, 8.5],
    [radius, 9.7], [radius, 11.3], [radius * .83, 11.6], [radius * .83, 12.5],
    [radius, 12.8], [radius, 13.5], [radius * .9, 14.2], [0, 14.2]].map(([x, y]) => new Vector2(x, y)), [shank, radius])
  return <group position={[0, y, 0]}>
    <mesh>
      <latheGeometry args={[shankProfile, 40]}/>
      <meshStandardMaterial color={steel} metalness={.57} roughness={.35}/>
    </mesh>
    <mesh>
      <latheGeometry args={[holderProfile, 40]}/>
      <meshStandardMaterial color={body} metalness={.46} roughness={.40}/>
    </mesh>
  </group>
}

function InsertPlate({ outline, seat, thickness, color }: {
  outline: Point[]; seat: Point; thickness: number; color: string
}) {
  const bevel = thickness * .17
  const { geometry, lift } = useMemo(() => {
    const shape = new Shape(outline.map(([x, y]) => new Vector2(x, y)))
    const geometry = new ExtrudeGeometry(shape, {
      depth: thickness, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1,
    })
    geometry.computeBoundingBox()
    const lift = -geometry.boundingBox!.min.y
    geometry.translate(0, lift, -thickness / 2)
    return { geometry, lift }
  }, [outline, thickness, bevel])
  useEffect(() => () => geometry.dispose(), [geometry])
  const screw = thickness * .55
  return <group>
    <mesh geometry={geometry}><meshStandardMaterial color={color} metalness={.42} roughness={.32}/></mesh>
    <group position={[seat[0], seat[1] + lift, thickness / 2]} rotation={[Math.PI / 2, 0, 0]}>
      <mesh>
        <cylinderGeometry args={[screw, screw, thickness * .19, 16]}/>
        <meshStandardMaterial color="#55585b" metalness={.54} roughness={.43}/>
      </mesh>
      <mesh position={[0, thickness * .102, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[screw * .52, 6]}/>
        <meshStandardMaterial color="#202124"/>
      </mesh>
    </group>
  </group>
}

function IndexableMill({ tool, steel, body }: { tool: CuttingTool; steel: string; body: string }) {
  const r = tool.diameterMm / 2
  const shell = tool.name === 'Shell mill'
  const heightRatio = shell ? .30 : tool.name === 'High-feed mill' ? .50 : tool.name === 'Indexable end mill' ? 1.28 : .62
  const h = Math.min(15, r * heightRatio)
  const plateHeight = Math.min(r * .33, h * .69)
  const halfWidth = plateHeight * .50
  const nose = tool.name === 'High-feed mill' ? halfWidth * .76 : halfWidth * .35
  const plate: Point[] = [[-nose, 0], [nose, 0], [halfWidth, plateHeight * .73],
    [halfWidth * .57, plateHeight], [-halfWidth, plateHeight * .86]]
  const angle = .58
  const profile: CutterProfile = {
    rings: [[.20, r * .83], [h * .25, r], [h * (shell ? .63 : .82), r], [h, r * .84]],
    grooveDepth: .37,
    phaseOffset: .12 - (Math.PI / 2 - angle) * tool.flutes / TAU,
  }
  return <group>
    <Cutter profile={profile} flutes={tool.flutes} color={body}/>
    {Array.from({ length: tool.flutes }, (_, index) => <group key={index} rotation={[0, angle + TAU * index / tool.flutes, 0]}>
      <mesh position={[0, plateHeight * .58, r * .77]}>
        <boxGeometry args={[halfWidth * 1.18, plateHeight * .67, r * .25]}/>
        <meshStandardMaterial color={body} metalness={.42} roughness={.46}/>
      </mesh>
      <group position={[0, 0, r * .89]}>
        <InsertPlate outline={plate} seat={[0, plateHeight * .52]} thickness={r * .069} color={steel}/>
      </group>
    </group>)}
    <Holder tool={tool} y={h} steel={steel} body={body}/>
  </group>
}

function TurningTool({ tool, steel, body }: { tool: CuttingTool; steel: string; body: string }) {
  const boring = tool.name === 'Boring bar'
  const parting = tool.name === 'Parting insert'
  const narrow = parting || tool.name === 'Grooving insert'
  const w = narrow ? tool.diameterMm / 2 : tool.diameterMm * .30
  const h = narrow ? 4.8 : tool.diameterMm * .7
  const thickness = narrow ? 1.1 : 1.8
  let outline: Point[] = [[0, 0], [w, h * .5], [0, h], [-w, h * .5]]
  if (boring) outline = [[0, 0], [w, h * .80], [-w, h * .80]]
  if (narrow) outline = [[-w, 0], [w, 0], [w * .87, h * .3], [w * .68, h],
    [-w * .68, h], [-w * .87, h * .3]]
  const holderWidth = parting ? 2.0 : narrow ? 4.0 : tool.shankMm * .65
  return <group>
    {boring ? <mesh position={[w * .48, h + 9, -2.7]}>
      <cylinderGeometry args={[tool.shankMm * .33, tool.shankMm * .33, 23, 28]}/>
      <meshStandardMaterial color={body} metalness={.49} roughness={.42}/>
    </mesh> : <mesh position={[0, h + 7.5, -2.3]}>
      <boxGeometry args={[holderWidth, 18, parting ? 2.5 : 5]}/>
      <meshStandardMaterial color={body} metalness={.49} roughness={.42}/>
    </mesh>}
    <mesh position={[0, h * .88, -1.8]}>
      <boxGeometry args={[holderWidth * .84, h * .95, 3]}/>
      <meshStandardMaterial color="#717478" metalness={.48} roughness={.44}/>
    </mesh>
    <InsertPlate outline={outline} seat={[0, h * .52]} thickness={thickness} color={steel}/>
  </group>
}

export const CncToolMesh = memo(function CncToolMesh({ tool, neutral = false }: { tool: CuttingTool; neutral?: boolean }) {
  const steel = neutral ? '#d3d3d3' : '#ccd2d8'
  const body = neutral ? '#4d4d4d' : '#454b53'
  if (tool.shape === 'insert') return <TurningTool tool={tool} steel={steel} body={body}/>
  if (['Face mill', 'High-feed mill', 'Indexable end mill', 'Shell mill'].includes(tool.name)) {
    return <IndexableMill tool={tool} steel={steel} body={body}/>
  }
  const profile = rotaryProfile(tool)
  return <group>
    <Cutter profile={profile} flutes={tool.flutes} color={steel}/>
    <Holder tool={tool} y={profile.rings.at(-1)![0]} steel={steel} body={body}/>
  </group>
})
