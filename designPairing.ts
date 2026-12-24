import type {SourceFile} from './designContracts'

export type KnownPair={drawingHashes:readonly string[];cadHashes:readonly string[]}
export type PairAssessment={status:'missing'|'conflict'|'unconfirmed'|'fixture'|'confirmed';key:string}

function id(value:string|null){return value?.trim().toUpperCase()||null}

export function assessDesignPair(drawing:SourceFile|null,cad:SourceFile|null,known:readonly KnownPair[],confirmation:string|null):PairAssessment{
  if(!drawing||!cad)return {status:'missing',key:''}
  const drawingPart=id(drawing.partNumber),cadPart=id(cad.partNumber)
  const drawingRev=id(drawing.revision),cadRev=id(cad.revision)
  const key=JSON.stringify([drawing.sha256,drawingPart,drawingRev,drawing.originalUnits,cad.sha256,cadPart,cadRev,cad.originalUnits])
  if((drawingPart&&cadPart&&drawingPart!==cadPart)||(drawingRev&&cadRev&&drawingRev!==cadRev))return {status:'conflict',key}
  if(known.some(pair=>pair.drawingHashes.includes(drawing.sha256)&&pair.cadHashes.includes(cad.sha256)))return {status:'fixture',key}
  return {status:key===confirmation?'confirmed':'unconfirmed',key}
}
