import type {Move} from './engine'

export const weldDefaults = {
 argonFlow: 10,
 preFlow: 1,
 postFlow: 4,
 extraPurge: 25,
 fillerGramsPerMeter: 14,
 tungstenArcMinutes: 120,
 argonRpPerM3: 100000,
 fillerRpPerKg: 180000,
 tungstenRpPerElectrode: 35000,
}
export type WeldAssumptions = typeof weldDefaults

function consumption(moves: Move[], assumptions: WeldAssumptions) {
 const arcs: {start: number, end: number}[] = []
 let arcSeconds = 0
 let weldMm = 0
 let previousWasArc = false
 for (const move of moves) {
  if (move.work) {
   arcSeconds += move.t1 - move.t0
   weldMm += move.mm
   if (previousWasArc) {
    // A new operation always has intervening travel in the current weld planner.
    arcs.at(-1)!.end = move.t1
   } else {
    arcs.push({start: move.t0, end: move.t1})
   }
  }
  previousWasArc = move.work
 }
 // Take the union of shielding windows so adjoining seams never count gas twice.
 const windows: typeof arcs = []
 for (const arc of arcs) {
  const start = arc.start - assumptions.preFlow
  const end = arc.end + assumptions.postFlow
  const last = windows.at(-1)
  if (last && start <= last.end) last.end = Math.max(last.end, end)
  else windows.push({start, end})
 }
 const jobSeconds = moves.at(-1)?.t1 ?? 0
 const shieldSeconds = windows.reduce((sum, w) => sum + w.end - w.start, 0)
 const shieldWithinJob = windows.reduce((sum,w) => sum + Math.max(0, Math.min(jobSeconds,w.end)-Math.max(0,w.start)),0)
 const extraSeconds = Math.max(0,jobSeconds-shieldWithinJob)*assumptions.extraPurge/100
 return {
  arcSeconds, weldMm, arcStarts: arcs.length, shieldSeconds, extraSeconds,
  argonLitres: (shieldSeconds+extraSeconds)*assumptions.argonFlow/60,
  fillerGrams: weldMm*assumptions.fillerGramsPerMeter/1000,
  tungstenElectrodeEquivalent: arcSeconds/(60*assumptions.tungstenArcMinutes),
 }
}

export function compareConsumables(original: Move[], candidate: Move[], assumptions: WeldAssumptions, jobs: number) {
 const a = consumption(original, assumptions)
 const b = consumption(candidate, assumptions)
 const quantities = [
  {name:'Argon',unit:'L',original:a.argonLitres,candidate:b.argonLitres,price:assumptions.argonRpPerM3/1000},
  {name:'Filler',unit:'g',original:a.fillerGrams,candidate:b.fillerGrams,price:assumptions.fillerRpPerKg/1000},
  {name:'Tungsten',unit:'electrode eq.',original:a.tungstenElectrodeEquivalent,candidate:b.tungstenElectrodeEquivalent,price:assumptions.tungstenRpPerElectrode},
 ]
 const rows = quantities.map(row => {
  const difference = row.original-row.candidate
  const savedPerJob = Math.abs(difference)<1e-10 ? 0 : difference
  return {...row,savedPerJob,savedPerMonth:savedPerJob*jobs,monthlySavingsRp:savedPerJob*jobs*row.price}
 })
 return {process:'TIG / GTAW scenario',provenance:'synthetic assumptions',assumptions,original:a,candidate:b,rows,monthlySavingsRp:rows.reduce((sum,row)=>sum+row.monthlySavingsRp,0)}
}
