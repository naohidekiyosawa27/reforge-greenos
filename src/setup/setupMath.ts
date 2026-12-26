/** Planning calculations in right-handed engineering XYZ (mm, Z up). */
export type Vec3 = [number, number, number]
export type Quaternion = [number, number, number, number]
export interface Pose {
  translationMm: Vec3
  quaternionXYZW: Quaternion
  units?: 'mm'
  frameId?: string
}
type Scalar = number | null | undefined
type Status = 'pass' | 'fail' | 'unknown'
const finite = (v: Scalar): v is number => typeof v === 'number' && Number.isFinite(v)
const nonnegative = (v: Scalar): v is number => finite(v) && v >= 0
const positive = (v: Scalar): v is number => finite(v) && v > 0
const fraction = (v: Scalar): v is number => nonnegative(v) && v <= 1
const result = (v: number) => Number.isFinite(v) ? v : null
function vector(v: unknown, length: number): boolean {
  return Array.isArray(v) && v.length === length && Array.from(v).every(Number.isFinite)
}
function unitQuaternion(pose: Pose): Quaternion {
  if (!pose || (pose.units !== undefined && pose.units !== 'mm') ||
      !vector(pose.translationMm, 3) || !vector(pose.quaternionXYZW, 4)) {
    throw new RangeError('Expected a finite pose expressed in millimetres')
  }
  const q = pose.quaternionXYZW
  const norm = Math.hypot(...q)
  if (!positive(norm)) throw new RangeError('Invalid quaternion norm')
  return [q[0]/norm, q[1]/norm, q[2]/norm, q[3]/norm]
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]
}
export function transformPoint(pose: Pose, point: Vec3): Vec3 {
  if (!vector(point, 3)) throw new RangeError('Invalid point')
  const [x,y,z,w] = unitQuaternion(pose)
  const axis: Vec3 = [x,y,z]
  const v = cross(axis, point)
  const u = cross(axis, v)
  return point.map((p,i) => p + 2*(w*v[i]+u[i]) + pose.translationMm[i]) as Vec3
}
/** Active rotation from engineering Z-up into renderer Y-up, retaining mm. */
export function engineeringToViewer([x,y,z]: Vec3): Vec3 { return [x,z,-y] }
export function viewerToEngineering([x,y,z]: Vec3): Vec3 { return [x,-z,y] }
export interface Aabb { min: Vec3; max: Vec3 }
function validBox(box: Aabb): boolean {
  return !!box && vector(box.min,3) && vector(box.max,3) && box.min.every((n,i) => n <= box.max[i])
}
/** Euclidean separation between closed, axis-aligned bounding boxes. */
export function aabbGapMm(a: Aabb, b: Aabb): number {
  if (!validBox(a) || !validBox(b)) throw new RangeError('Invalid AABB bounds')
  return Math.hypot(...a.min.map((v,i) => Math.max(0,v-b.max[i],b.min[i]-a.max[i])))
}
export function checkAabbClearance(a: Aabb, b: Aabb, requiredMm: Scalar): {gapMm:number|null; status:Status} {
  if (!validBox(a) || !validBox(b)) return {gapMm:null,status:'unknown'}
  const gapMm = aabbGapMm(a,b)
  const overlaps = a.min.every((v,i) => Math.max(v,b.min[i]) < Math.min(a.max[i],b.max[i]))
  // Boundary contact meets a zero clearance requirement, positive-volume overlap fails.
  return {gapMm,status:!nonnegative(requiredMm) ? 'unknown' : overlaps || gapMm < requiredMm ? 'fail' : 'pass'}
}

export interface Contact { pointLocalMm: Vec3; normalLocal: Vec3 }
/** Rank of scaled G via complete-pivot elimination, cutoff relative to its largest entry. */
export function locatingRank(contacts: readonly Contact[] | null, referenceLengthMm: Scalar, relativeTolerance = 1e-9): number|null {
  if (!contacts || !positive(referenceLengthMm) || !positive(relativeTolerance) || relativeTolerance >= 1) return null
  const rows: number[][] = []
  for (const {pointLocalMm,normalLocal} of contacts) {
    if (!vector(pointLocalMm,3) || !vector(normalLocal,3)) return null
    const norm = Math.hypot(...normalLocal)
    if (!positive(norm)) return null
    const n = normalLocal.map(v => v/norm) as Vec3
    const r = pointLocalMm.map(v => v/referenceLengthMm) as Vec3
    const row = [...n,...cross(r,n)]
    if (!row.every(Number.isFinite)) return null
    rows.push(row)
  }
  let scale = 0
  for (const row of rows) scale = Math.max(scale,...row.map(Math.abs))
  let rank = 0
  while (rank < Math.min(6,rows.length)) {
    let pivotRow = rank, pivotCol = rank
    for (let i=rank;i<rows.length;i++) for (let j=rank;j<6;j++) {
      if (Math.abs(rows[i][j]) > Math.abs(rows[pivotRow][pivotCol])) { pivotRow=i; pivotCol=j }
    }
    if (Math.abs(rows[pivotRow][pivotCol]) <= scale*relativeTolerance) break
    ;[rows[rank],rows[pivotRow]] = [rows[pivotRow],rows[rank]]
    for (const row of rows) [row[rank],row[pivotCol]] = [row[pivotCol],row[rank]]
    for (let i=rank+1;i<rows.length;i++) {
      const multiplier = rows[i][rank]/rows[rank][rank]
      for (let j=rank+1;j<6;j++) rows[i][j] -= multiplier*rows[rank][j]
    }
    rank++
  }
  return rank
}

/** Rectangular linear-elastic strip, one fixed end, transverse tip load magnitude. */
export function cantilever({bMm,hMm,lengthMm,forceN,modulusMPa}: {
  bMm:Scalar; hMm:Scalar; lengthMm:Scalar; forceN:Scalar; modulusMPa:Scalar
}) {
  const inertiaMm4 = positive(bMm) && positive(hMm) ? result(bMm*hMm**3/12) : null
  const moment = positive(lengthMm) && nonnegative(forceN) ? result(lengthMm*forceN) : null
  const stressMPa = positive(inertiaMm4) && finite(moment) && positive(hMm) ? result(moment*hMm/(2*inertiaMm4)) : null
  const deflectionMm = positive(inertiaMm4) && finite(moment) && positive(lengthMm) && positive(modulusMPa)
    ? result(moment*lengthMm**2/(3*modulusMPa*inertiaMm4)) : null
  return {inertiaMm4,stressMPa,deflectionMm}
}
export function clampRatingStatus(forceN: Scalar, ratingN: Scalar): Status {
  return !nonnegative(forceN) || !nonnegative(ratingN) ? 'unknown' : forceN <= ratingN ? 'pass' : 'fail'
}
export function frictionCheck(normalN: Scalar, mu: Scalar, demandN: Scalar) {
  const availableN = nonnegative(normalN) && nonnegative(mu) ? result(normalN*mu) : null
  return {availableN,status:clampRatingStatus(demandN,availableN)}
}
export function reachEnvelope(distanceMm: Scalar, radiusMm: Scalar) {
  if (!nonnegative(distanceMm) || !positive(radiusMm)) return 'unknown'
  return distanceMm <= radiusMm ? 'inside-proxy' : 'outside'
}
export type RotationMatrix = [Vec3,Vec3,Vec3] // Rows of a proper right-handed rotation.
function dot(a: Vec3,b: Vec3) { return a.reduce((sum,v,i) => sum+v*b[i],0) }
function isRotation(r: RotationMatrix) {
  return r?.length === 3 && r.every(row => vector(row,3)) &&
    r.every((a,i) => r.every((b,j) => Math.abs(dot(a,b)-Number(i===j)) <= 1e-9)) &&
    dot(cross(r[0],r[1]),r[2]) > 0
}
export function orientationErrorRad(a: RotationMatrix,b: RotationMatrix) {
  if (!isRotation(a) || !isRotation(b)) return null
  const trace = a.reduce((sum,row,i) => sum+dot(row,b[i]),0)
  return Math.acos(Math.min(1,Math.max(-1,(trace-1)/2)))
}

export interface SetupEvent {
  id?: string; type?: string; evidence?: string
  startS: Scalar; endS: Scalar; operators: Scalar
  blocksMachine: boolean|null; machinePowerKw: Scalar
}
export interface EventSummary {
  setupMakespanS:number|null; operatorSeconds:number|null
  blockedMachineSeconds:number|null; setupEnergyKWh:number|null
}
/** One machine, power is total machine draw. Staff counts are distinct concurrent assignments. */
export function summarizeEvents(events: readonly SetupEvent[] | null): EventSummary {
  const unknown = {setupMakespanS:null,operatorSeconds:null,blockedMachineSeconds:null,setupEnergyKWh:null}
  if (!events) return unknown
  const intervals = []
  let operatorSeconds: number|null = 0
  for (const e of events) {
    const {startS,endS,operators} = e
    if (!nonnegative(startS) || !nonnegative(endS) || endS < startS) return unknown
    if (endS > startS) {
      operatorSeconds = finite(operatorSeconds) && nonnegative(operators) && Number.isInteger(operators)
        ? result(operatorSeconds + (endS-startS)*operators) : null
    }
    intervals.push({...e,startS,endS})
  }
  const edges = [...new Set(intervals.flatMap(e => [e.startS,e.endS]))].sort((a,b) => a-b)
  let blockedMachineSeconds: number|null = 0, setupEnergyKWh: number|null = 0
  for (let i=1;i<edges.length;i++) {
    const start = edges[i-1], duration = edges[i]-start
    const active = intervals.filter(e => e.startS <= start && e.endS > start)
    if (blockedMachineSeconds !== null) {
      if (active.some(e => e.blocksMachine === true)) blockedMachineSeconds += duration
      else if (active.some(e => e.blocksMachine !== false)) blockedMachineSeconds = null
    }
    // Conflicting or unobserved machine states (including gaps) have unknown power.
    const power = active[0]?.machinePowerKw
    setupEnergyKWh = finite(setupEnergyKWh) && nonnegative(power) && active.every(e => e.machinePowerKw === power)
      ? result(setupEnergyKWh + power*(duration/3600)) : null
  }
  return {setupMakespanS:edges.length ? edges[edges.length-1]-edges[0] : 0,operatorSeconds,blockedMachineSeconds,setupEnergyKWh}
}
export function specificEnergyKWh(energyKWh:Scalar, acceptedParts:Scalar) {
  return nonnegative(energyKWh) && positive(acceptedParts) && Number.isInteger(acceptedParts) ? result(energyKWh/acceptedParts) : null
}
export interface EconomicsInputs {
  setupsPerMonth:Scalar; laborRateRpH:Scalar; machineContributionRpH:Scalar
  laborRealization:Scalar; machineRealization:Scalar
  directSavingsRp?:Scalar; recurringCostRp?:Scalar; investmentRp?:Scalar
}
export function monthlyEconomics(baseline:EventSummary,candidate:EventSummary,p:EconomicsInputs) {
  function hours(before:Scalar,after:Scalar) {
    return nonnegative(before) && nonnegative(after) && nonnegative(p.setupsPerMonth)
      ? result((before-after)/3600*p.setupsPerMonth) : null
  }
  const operatorHoursSaved = hours(baseline.operatorSeconds,candidate.operatorSeconds)
  const machineHoursSaved = hours(baseline.blockedMachineSeconds,candidate.blockedMachineSeconds)
  const grossPotentialRp = finite(operatorHoursSaved) && finite(machineHoursSaved) &&
    nonnegative(p.laborRateRpH) && nonnegative(p.machineContributionRpH) && fraction(p.laborRealization) && fraction(p.machineRealization)
    ? result(operatorHoursSaved*p.laborRateRpH*p.laborRealization + machineHoursSaved*p.machineContributionRpH*p.machineRealization) : null
  const netMonthlyRp = finite(grossPotentialRp) && finite(p.directSavingsRp) && nonnegative(p.recurringCostRp)
    ? result(grossPotentialRp+p.directSavingsRp-p.recurringCostRp) : null
  const paybackMonths=positive(netMonthlyRp)&&nonnegative(p.investmentRp)?result(p.investmentRp/netMonthlyRp):null
  return {operatorHoursSaved,machineHoursSaved,grossPotentialRp,netMonthlyRp,paybackMonths}
}
