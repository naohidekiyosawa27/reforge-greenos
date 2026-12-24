import {tools, type CuttingTool} from './cncCatalog'
import {cursor, type CncResults, type CncSegment, type XYZ} from './cncEngine'
import type {Aabb} from '../setup/setupMath'

type Interval = [number, number]
type Part = 'tool' | 'holder'
type UncheckedReason = 'motion' | 'orientation' | 'tool'

export interface VerticalCylinder {
  radiusMm: number
  bottomMm: number
  topMm: number
}

export interface CrashContact {
  segmentId: number
  operationId: string
  toolId: string
  part: Part
  fixtureNumber: number
  motion: CncSegment['motion_type']
  phase?: CncSegment['phase']
  startS: number
  endS: number
  reviewS: number
  pointMm: XYZ
}

const axes = [0, 1, 2] as const
const travel: Interval = [0, 1]
const toolsById = new Map(tools.map(tool => [tool.id, tool]))
const chordMotions = new Set<CncSegment['motion_type']>([
  'rapid', 'cutting', 'plunge', 'retract', 'ramp', 'circular interpolation', 'helical interpolation', 'dwell',
])

function axisInterval(start: number, delta: number, min: number, max: number): Interval | null {
  if (delta === 0) return min <= start && start <= max ? travel : null
  const a = (min - start) / delta
  const b = (max - start) / delta
  return [Math.min(a, b), Math.max(a, b)]
}

function overlap(...intervals: (Interval | null)[]): Interval | null {
  let entry = 0
  let exit = 1
  for (const interval of intervals) {
    if (!interval) return null
    entry = Math.max(entry, interval[0])
    exit = Math.min(exit, interval[1])
  }
  // Allow a few floating-point ulps when closed boundaries meet.
  if (entry > exit + 8 * Number.EPSILON) return null
  const clampedExit = Math.max(0, exit)
  return [Math.min(entry, clampedExit), clampedExit]
}

/** Continuous translation of a fixed +Z cylinder against a closed AABB in the same mm frame. */
export function sweepVerticalCylinder(start: XYZ, end: XYZ, box: Aabb, cylinder: VerticalCylinder): Interval | null {
  const [x, y, z] = start
  const dx = end[0] - x, dy = end[1] - y, dz = end[2] - z
  const {radiusMm: r, bottomMm, topMm} = cylinder
  const [left, front, bottom] = box.min
  const [right, back, top] = box.max
  const xOuter = axisInterval(x, dx, left - r, right + r)
  const yOuter = axisInterval(y, dy, front - r, back + r)
  const scope = overlap(axisInterval(z, dz, bottom - topMm, top - bottomMm), xOuter, yOuter)
  if (!scope) return null

  // The round XY dilation is the union of two rectangles and four corner disks.
  const intervals = [overlap(scope, axisInterval(x, dx, left, right)), overlap(scope, axisInterval(y, dy, front, back))]
  const distance = Math.hypot(dx, dy)
  for (const cornerX of [left, right]) for (const cornerY of [front, back]) {
    const rx = cornerX - x, ry = cornerY - y
    if (distance === 0) {
      if (Math.hypot(rx, ry) <= r) intervals.push(scope)
      continue
    }
    const unitX = dx / distance, unitY = dy / distance
    const perpendicular = Math.abs(rx * unitY - ry * unitX)
    if (perpendicular > r + 8 * Number.EPSILON * Math.max(1, r, Math.abs(rx), Math.abs(ry))) continue
    const along = rx * unitX + ry * unitY
    const halfChord = Math.sqrt(Math.max(0, (r - perpendicular) * (r + perpendicular)))
    intervals.push(overlap(scope, [(along - halfChord) / distance, (along + halfChord) / distance]))
  }
  const hits = intervals.filter((interval): interval is Interval => interval !== null)
  // The rounded rectangle and the axial interval are convex, so their contact on a line is contiguous.
  return hits.length ? [Math.min(...hits.map(hit => hit[0])), Math.max(...hits.map(hit => hit[1]))] : null
}

function proxies(tool: CuttingTool): Record<Part, VerticalCylinder> | null {
  const {radiusMm, holderRadiusMm} = tool.envelope
  const {stickOutMm, overallMm} = tool
  if (tool.shape === 'insert' || ![radiusMm, holderRadiusMm, stickOutMm, overallMm].every(n => Number.isFinite(n) && n > 0) || overallMm <= stickOutMm) return null
  // Extend the catalogue's radial envelopes over straight axial spans. The holder uses the
  // inserted portion of the nominal tool length as its assumed axial span.
  return {tool: {radiusMm, bottomMm: 0, topMm: stickOutMm},
    holder: {radiusMm: holderRadiusMm, bottomMm: stickOutMm, topMm: overallMm}}
}

function firstTrue(low: number, high: number, predicate: (time: number) => boolean) {
  for (let step = 0; step < 54; step++) {
    const mid = low + (high - low) / 2
    if (mid === low || mid === high) break
    if (predicate(mid)) high = mid
    else low = mid
  }
  return high
}

function timeAtFraction(segment: CncSegment, fraction: number, axis: number) {
  const {startS, endS, start_position, end_position} = segment
  if (fraction === 0) return startS
  if (fraction === 1) return endS
  if (segment.acceleration_mm_s2 === null) return startS + fraction * (endS - startS)
  const delta = end_position[axis] - start_position[axis]
  const coordinate = start_position[axis] + fraction * delta
  const motion = [segment]
  return firstTrue(startS, endS, seconds => {
    const point = cursor(motion, seconds).point[axis]
    return delta > 0 ? point >= coordinate : point <= coordinate
  })
}

function mountedWindow(segment: CncSegment): {toolId: string | null | undefined; startS: number; endS: number} {
  const {startS, endS, phase} = segment
  const motion = [segment]
  if (phase === 'Install tool') {
    const toolId = cursor(motion, endS).mountedTool
    return {toolId, startS: firstTrue(startS, endS, seconds => !!cursor(motion, seconds).mountedTool), endS}
  }
  if (phase === 'Return previous tool') {
    const toolId = cursor(motion, startS).mountedTool
    return {toolId, startS, endS: firstTrue(startS, endS, seconds => !cursor(motion, seconds).mountedTool)}
  }
  return {toolId: segment.tool_id, startS, endS}
}

const finitePoint = (point: XYZ) => Array.isArray(point) && point.length === 3 && axes.every(axis => Number.isFinite(point[axis]))

export function inspectCncCrashes(program: Pick<CncResults['optimized'], 'segments' | 'fixtures'>) {
  const contacts: CrashContact[] = []
  const uncheckedSegments: {segmentId: number; operationId: string; startS: number; reason: UncheckedReason}[] = []
  const invalidFixtureNumbers: number[] = []
  const fixtures = program.fixtures.flatMap((box, index) => {
    if (box && finitePoint(box.min) && finitePoint(box.max) && axes.every(axis => box.min[axis] <= box.max[axis]))
      return [{box, fixtureNumber: index + 1}]
    invalidFixtureNumbers.push(index + 1)
    return []
  })
  let checkedSegments = 0
  if (fixtures.length) for (const segment of program.segments) {
    const {segment_id: segmentId, operation_id: operationId, start_position: start, end_position: end,
      motion_type: motion, orientation, phase, startS, endS, estimated_duration_s: duration} = segment
    const unchecked = (reason: UncheckedReason) => uncheckedSegments.push({segmentId, operationId, startS, reason})
    if (!finitePoint(start) || !finitePoint(end) || ![startS, endS, duration].every(Number.isFinite) ||
      startS < 0 || endS <= startS || duration <= 0) {
      unchecked('motion')
      continue
    }
    const stationary = axes.every(axis => start[axis] === end[axis])
    const supportedMotion = motion === 'tool change' ? stationary &&
      (phase === 'Index magazine' || phase === 'Install tool' || phase === 'Return previous tool') : !phase && chordMotions.has(motion)
    if (!supportedMotion) {
      unchecked('motion')
      continue
    }
    if (phase === 'Index magazine' && !segment.tool_id) continue
    if (!finitePoint(orientation) || orientation[0] !== 0 || orientation[1] !== 0 || orientation[2] !== 1) {
      unchecked('orientation')
      continue
    }
    const mounted = mountedWindow(segment)
    const tool = mounted.toolId ? toolsById.get(mounted.toolId) : undefined
    const bodies = tool && proxies(tool)
    if (!tool || !bodies) {
      unchecked('tool')
      continue
    }

    checkedSegments++
    const delta = end.map((value, axis) => value - start[axis]) as XYZ
    const majorAxis = axes.reduce((a, b) => Math.abs(delta[b]) > Math.abs(delta[a]) ? b : a)
    for (const {box, fixtureNumber} of fixtures) for (const part of ['tool', 'holder'] as const) {
      const hit = sweepVerticalCylinder(start, end, box, bodies[part])
      if (!hit) continue
      const entryS = stationary ? mounted.startS : timeAtFraction(segment, hit[0], majorAxis)
      const exitS = stationary ? mounted.endS : timeAtFraction(segment, hit[1], majorAxis)
      // Playback assigns a shared boundary to the next segment. Stay inside this segment when seeking.
      const seekLimit = endS - Math.min((endS - startS) / 2, Math.max(1e-8, 2 * Number.EPSILON * endS))
      contacts.push({segmentId, operationId, motion, phase, toolId: tool.id, part, fixtureNumber,
        startS: entryS, endS: exitS, reviewS: entryS < endS ? entryS : seekLimit,
        pointMm: start.map((value, axis) => value + delta[axis] * hit[0]) as XYZ})
    }
  }
  contacts.sort((a, b) => a.startS - b.startS || a.segmentId - b.segmentId || a.fixtureNumber - b.fixtureNumber)
  return {contacts, checkedSegments, uncheckedSegments, fixtureCount: fixtures.length, invalidFixtureNumbers}
}
