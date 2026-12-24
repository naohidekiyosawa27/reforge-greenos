import type {Move,P} from '../path/engine'
import type {Aabb} from './setupMath'

/** Segment versus closed AABB expanded on each axis (conservative for a round tip). */
export function envelopeEntry(a:P,b:P,box:Aabb,expandMm:number):number|null {
 let entry=0,exit=1
 for(let i=0;i<3;i++){
  const step=b[i]-a[i],min=box.min[i]-expandMm,max=box.max[i]+expandMm
  if(Math.abs(step)<1e-12){
   if(a[i]<min||a[i]>max)return null
   continue
  }
  const first=(min-a[i])/step,last=(max-a[i])/step
  entry=Math.max(entry,Math.min(first,last))
  exit=Math.min(exit,Math.max(first,last))
  if(entry>exit)return null
 }
 return entry
}
export function crossesEnvelope(a:P,b:P,box:Aabb,expandMm:number):boolean {
 return envelopeEntry(a,b,box,expandMm)!==null
}
export function inspectSetupMotion(moves:Move[],boxes:(Aabb&{instanceId?:string})[],expandMm:number){
 const hits=moves.flatMap((move,index)=>{
  let first:{entry:number;fixture:string}|undefined
  for(const [boxIndex,box] of boxes.entries()){
   const entry=envelopeEntry(move.a,move.b,box,expandMm)
   if(entry!==null&&(!first||entry<first.entry))first={entry,fixture:box.instanceId??`#${boxIndex+1}`}
  }
  return first?[{segment:index+1,operation:move.id,process:move.work,fixture:first.fixture,
   seconds:move.t0+first.entry*(move.t1-move.t0)}]:[]
 })
 const flaggedProcess=hits.filter(hit=>hit.process).length
 return {checkedSegments:moves.length,flaggedProcess,flaggedTravel:hits.length-flaggedProcess,hits,
  expandMm,method:'Continuous tip segment vs expanded fixture AABB',holderStatus:'unknown'}
}
