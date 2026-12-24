import type {Annotation, Bounds2, LengthUnit, RequirementKind} from './designContracts'

export type DrawingPoint = [number,number]
export type DatumBox={box:Bounds2;quad:[DrawingPoint,DrawingPoint,DrawingPoint,DrawingPoint]}

export interface GdtStack {
  id:string
  box:Bounds2
  row:number
  total:number
}

export interface GdtFrame {
  annotation:Annotation
  kind:RequirementKind
  characteristic:string|null
  tolerance:number|null
  datumRefs:string[]
  zone:'diameter'|'plain'|null
  modifierTokens:string[]
  source:'vector'|'image'
  notes:string[]
  unit?:LengthUnit
  target?:DrawingPoint
  stack?:GdtStack
  cellModel?: {id:string;candidates:(string|null)[];usedColumns:number[]}
  rectification?:[DrawingPoint,DrawingPoint,DrawingPoint]
}

export interface GdtRegistration {
  page:number
  horizontal:0|1|2
  vertical:0|1|2
  offset:DrawingPoint
  scale:DrawingPoint
  radius:number
}

export interface GdtLinkResult {
  status:'candidate'|'ambiguous'|'unmatched'
  featureIds:string[]
  reason:'registered-view'|'nearby-nominal'|'repeated-match'|'needs-registration'|'no-features'|'unit-required'|'ap242-control'
  stepControlId?:string
  directFaceIds?:string[]
}
