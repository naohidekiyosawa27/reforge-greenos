import type {Annotation, Bounds2, Feature, LengthUnit, StepToleranceControl} from './designContracts'
import {isNumber, toMm} from './designEngine'
import type {DrawingPoint, GdtFrame, GdtLinkResult, GdtRegistration} from './designGdtTypes'

// Drawing distances are fractions of the page. Size agreement follows the Design Studio review check.
const maxCalloutGap = .045
const competingCalloutGap = .006
const nominalAgreementMm = .02
const diameterTypes = new Set<Feature['type']>(['through-hole', 'blind-hole', 'bore-wall', 'shaft-od'])
const controlText = /[⌖⊕⏥⟂⊥∥⌓↗⌭○∠⌒|│]|^\s*\/\/|\b(?:position|flatness|perpendicularity|parallelism|profile|runout|cylindricity|circularity|angularity|straightness|concentricity|symmetry|FCF)\b/iu
const dimensionalNumber = String.raw`(?:\d+\s+\d+\s*/\s*\d+|\d+\s*/\s*\d+|\d+[.,]\d+|[.,]\d+|\d+)(?![\d.,/])`
const diameterBefore = new RegExp(String.raw`(?:[Ø⌀∅]|\bDIA(?:METER)?(?![a-z])(?:\.(?=\s))?)\s*(${dimensionalNumber})`, 'giu')
const diameterAfter = new RegExp(String.raw`(?:^|[\s(])(${dimensionalNumber})\s*DIA(?:METER)?\b\.?`, 'giu')
const quantityToken = /(?:^|[\s(|│])(?:(\d+)\s*[x×]|[x×]\s*(\d+))(?=\s|[Ø⌀∅)|│]|DIA|$)/gi
const quantityAfter = /^\s*\(?\s*[x×]\s*(\d+)\s*\)?(?=\s*(?:$|[±+;)]|(?:THRU|THROUGH|PLACES|HOLES|TYP)\b))/i

function hasRepeatedQuantity(text: string) {
  return Array.from(text.matchAll(quantityToken)).some(match => Number(match[1] ?? match[2]) > 1)
}

function calloutValue(value: string, unit: LengthUnit) {
  if (!value.includes('/')) return Number(value.replace(',', '.'))
  if (unit !== 'in') return NaN
  const match = /^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/.exec(value)
  return match ? Number(match[1] ?? 0) + Number(match[2]) / Number(match[3]) : NaN
}

function readCallouts(raw: string, unit: LengthUnit, frameTolerance: number | null) {
  if (controlText.test(raw)) return []
  const matches = [...raw.matchAll(diameterBefore), ...raw.matchAll(diameterAfter)]
  return matches.flatMap(match => {
    const before = raw.slice(0, match.index)
    const after = raw.slice(match.index + match[0].length)
    if (/[±+−-]\s*$|\b(?:tol(?:erance)?\.?|zone)\s*[:=]?\s*$/i.test(before)) return []
    const explicitUnit = /^\s*(mm\b|in(?:ch(?:es)?)?\b|")/i.exec(after)?.[1].toLowerCase()
    if (explicitUnit && unit !== (explicitUnit === 'mm' ? 'mm' : 'in')) return []
    const nominal = calloutValue(match[1], unit)
    // A detached diameter cell can still be a frame tolerance if its box falls just outside the frame.
    if (!isNumber(nominal) || nominal <= 0 || (frameTolerance !== null && Math.abs(nominal - frameTolerance) < 1e-9)) return []
    const repeated = hasRepeatedQuantity(before) || Number(quantityAfter.exec(after)?.[1] ?? 1) > 1
    return [{mm: toMm(nominal, unit), repeated}]
  })
}

function annotationGap(a: Bounds2, b: Bounds2) {
  const x = Math.max(a[0] - (b[0] + b[2]), b[0] - (a[0] + a[2]))
  const y = Math.max(a[1] - (b[1] + b[3]), b[1] - (a[1] + a[3]))
  return x < 0 && y < 0 ? null : Math.hypot(Math.max(0, x), Math.max(0, y))
}

function isControlCell(box: Bounds2, control: Bounds2) {
  const gap = box[0] - (control[0] + control[2])
  const rows = Math.abs(box[1] + box[3] / 2 - control[1] - control[3] / 2)
  return annotationGap(box, control) === null ||
    (gap >= -.002 && gap <= .018 && rows <= Math.max(.002, Math.min(box[3], control[3]) * .45))
}

function nearbyCallouts(frame: GdtFrame, annotations: Annotation[], unit: LengthUnit) {
  const source = frame.annotation
  const sameView = annotations.filter(annotation => annotation.sourceId === source.sourceId && annotation.page === source.page &&
    (!source.viewId || !annotation.viewId || source.viewId === annotation.viewId))
  const controls = sameView.filter(annotation => annotation.type === 'GD&T frame' || controlText.test(annotation.raw))
  const nearby = sameView.flatMap(annotation => {
    if (annotation.id === source.id || annotation.type === 'GD&T frame') return []
    const distance = annotationGap(frame.stack?.box??source.box, annotation.box)
    if (distance === null || !isNumber(distance) || distance > maxCalloutGap) return []
    const callouts = readCallouts(annotation.raw, unit, frame.tolerance)
    if (!callouts.length || controls.some(control => isControlCell(annotation.box, control.box))) return []
    return callouts.map(callout => ({...callout, distance}))
  })
  const best = nearby.reduce((nearest, callout) => Math.min(nearest, callout.distance), Infinity)
  return nearby.filter(callout => callout.distance - best <= competingCalloutGap)
}

function compatibleFeature(frame: GdtFrame, {type}: Feature) {
  if (frame.kind === 'flatness') return type === 'datum-candidate' || type === 'pocket' || type === 'slot'
  if (frame.zone === 'diameter' || frame.kind === 'runout' || frame.kind === 'diameter') return diameterTypes.has(type)
  if (frame.kind === 'position') return diameterTypes.has(type) || type === 'pocket' || type === 'slot'
  return type !== 'unknown' && type !== 'weld-seam'
}

function registrationTarget(frame: GdtFrame, registration: GdtRegistration): DrawingPoint | null {
  const {page, horizontal, vertical, offset, scale, radius} = registration
  const target = frame.target
  if (!target || target.length !== 2 || !target.every(value => isNumber(value) && value >= 0 && value <= 1) ||
      page !== frame.annotation.page || ![0, 1, 2].includes(horizontal) || ![0, 1, 2].includes(vertical) || horizontal === vertical ||
      offset.length !== 2 || !offset.every(isNumber) || scale.length !== 2 || !scale.every(value => isNumber(value) && value !== 0) ||
      !isNumber(radius) || radius <= 0) return null
  return target
}

function projectedMatches(features: Feature[], registration: GdtRegistration, target: DrawingPoint) {
  const {horizontal, vertical, offset, scale, radius} = registration
  const projected: Feature[] = []
  for (const feature of features) {
    const center = feature.centerMm
    if (!center || center.length !== 3 || !center.every(isNumber)) return null
    const x = offset[0] + scale[0] * center[horizontal]
    const y = offset[1] + scale[1] * center[vertical]
    if (Math.hypot(target[0] - x, target[1] - y) <= radius) projected.push(feature)
  }
  return projected
}

function link(status: GdtLinkResult['status'], reason: GdtLinkResult['reason'], features: Feature[] = []): GdtLinkResult {
  return {status, reason, featureIds: features.map(feature => feature.id)}
}

export function matchStepDrawingControl(frame:GdtFrame,frames:GdtFrame[],unit:LengthUnit|null,controls:StepToleranceControl[]):GdtLinkResult|undefined{
  if(!unit||!controls.length)return
  const stack=frame.stack
  const rows=stack?frames.filter(member=>member.stack?.id===stack.id&&member.annotation.page===frame.annotation.page&&
    member.annotation.sourceId===frame.annotation.sourceId).sort((a,b)=>a.stack!.row-b.stack!.row):[frame]
  if(stack&&(rows.length!==stack.total||rows.some((row,i)=>row.stack?.row!==i+1||row.stack.total!==stack.total)))return
  const keys=rows.map(row=>{
    if(row.tolerance===null||!row.zone||row.notes.some(note=>/^(?:Unparsed|One or more cells|Repeated application)/.test(note)))return null
    const modifier=row.modifierTokens.length===0?null:row.modifierTokens.length===1&&/^(?:Ⓜ|\(M\)|MMC)$/i.test(row.modifierTokens[0])?'MMC':undefined
    if(modifier===undefined)return null
    return {kind:row.kind,mm:toMm(row.tolerance,row.unit??unit),zone:row.zone,datums:row.datumRefs,modifier}
  })
  if(keys.some(key=>key===null))return
  const matches=controls.filter(control=>control.segments.length===keys.length&&control.segments.every((segment,i)=>{
    const key=keys[i]!
    return segment.kind===key.kind&&Math.abs(segment.mm-key.mm)<1e-7&&segment.zone===key.zone&&
      segment.modifier===key.modifier&&segment.datums.join('|')===key.datums.join('|')
  }))
  if(matches.length>1)return {status:'ambiguous',reason:'repeated-match',featureIds:[]}
  if(matches.length===1)return {status:'candidate',reason:'ap242-control',featureIds:[],
    stepControlId:matches[0].id,directFaceIds:matches[0].faceIds}
}

/** Suggest links for review using only separately identified drawing evidence and STEP feature estimates. */
export function suggestGdtLinks(frame: GdtFrame, annotations: Annotation[], features: Feature[], unit: LengthUnit | null,
  registration?: GdtRegistration): GdtLinkResult {
  if (!features.length) return link('unmatched', 'no-features')
  if (!unit) return link('unmatched', 'unit-required')
  if (frame.kind === 'unsupported-fcf') return link('unmatched', 'needs-registration')

  const compatible = features.filter(feature => feature.instanceId && compatibleFeature(frame, feature))
  const callouts = nearbyCallouts(frame, annotations, unit)
  const bySize = compatible.filter(({type, sizeMm}) => diameterTypes.has(type) && isNumber(sizeMm) && sizeMm > 0 &&
    callouts.some(({mm}) => Math.abs(sizeMm - mm) <= nominalAgreementMm + 1e-9))

  if (registration) {
    const target = registrationTarget(frame, registration)
    const matches = target && projectedMatches(callouts.length ? bySize : compatible, registration, target)
    if (matches) {
      if (matches.length === 1) return link('candidate', 'registered-view', matches)
      if (matches.length > 1) return link('ambiguous', 'repeated-match', matches)
      return link('unmatched', 'needs-registration')
    }
  }

  if (!bySize.length) return link('unmatched', 'needs-registration')
  if (bySize.length > 1 || hasRepeatedQuantity(frame.annotation.raw) ||
      callouts.some(callout => callout.repeated || Math.abs(callout.mm - callouts[0].mm) > 1e-9))
    return link('ambiguous', 'repeated-match', bySize)
  return link('candidate', 'nearby-nominal', bySize)
}
