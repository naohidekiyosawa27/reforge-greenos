import type {Annotation, Bounds2, RequirementKind} from './designContracts'
import type {GdtFrame} from './designGdtTypes'

const controls:Record<string,[string,RequirementKind]>={
  '⌖':['position','position'], '⊕':['position','position'], position:['position','position'],
  '⏥':['flatness','flatness'], flatness:['flatness','flatness'],
  '⟂':['perpendicularity','perpendicularity'], '⊥':['perpendicularity','perpendicularity'], perpendicularity:['perpendicularity','perpendicularity'],
  '∥':['parallelism','parallelism'], '//':['parallelism','parallelism'], parallelism:['parallelism','parallelism'],
  '⌓':['profile of a surface','surface-profile'], 'surface profile':['profile of a surface','surface-profile'],
  'profile of a surface':['profile of a surface','surface-profile'], 'profile of surface':['profile of a surface','surface-profile'],
  '↗':['circular runout','runout'], runout:['runout','runout'], 'circular runout':['circular runout','runout'],
  'total runout':['total runout','unsupported-fcf'],
  '⌭':['cylindricity','unsupported-fcf'], cylindricity:['cylindricity','unsupported-fcf'],
  circularity:['circularity','unsupported-fcf'], '○':['circularity','unsupported-fcf'],
  '∠':['angularity','unsupported-fcf'], angularity:['angularity','unsupported-fcf'],
  straightness:['straightness','unsupported-fcf'], '⌒':['profile of a line','unsupported-fcf'],
  'profile of line':['profile of a line','unsupported-fcf'], 'profile of a line':['profile of a line','unsupported-fcf'],
  concentricity:['concentricity','unsupported-fcf'], symmetry:['symmetry','unsupported-fcf'],
}
const identifiers=Object.keys(controls).sort((a,b)=>b.length-a.length)
  .map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')
const startControl=new RegExp(`^(?:\\s*[\\[|]\\s*)?(${identifiers})(?![a-z])`,'i')
const laterControl=new RegExp(`(?:^|\\s)(${identifiers})(?![a-z])`,'i')
const number=/^(?:(⌀|Ø|∅|DIA\.?|DIAMETER)\s*)?((?:\d+[.,]\d+|[.,]\d+|\d+))(?![\d.,])(?:\s*(mm|in(?:ch(?:es)?)?)(?![A-Z]))?/i
const modifier=/^(Ⓜ|Ⓛ|Ⓢ|Ⓟ|Ⓕ|Ⓣ|\([MLSPFT]\)|\b(?:MMC|LMC|RFS)\b)/i
const datum=/^([A-Z]{1,2})(?![A-Z0-9])(?:\s*-\s*([A-Z]{1,2})(?![A-Z0-9]))?/
const trimSeparator=(s:string)=>s.replace(/^[\s|│:;[\]]+/,'').replace(/^,(?!\d)\s*/,'')

export function parseGdtText(raw:string, photoBox=false):Omit<GdtFrame,'annotation'|'source'>|null {
  const text=raw.replace(/[\u00a0\u2007\u202f]/g,' ').replace(/│/g,'|').trim()
  if(!text)return null
  const match=startControl.exec(text)??(/^REQ[-\s]\d+\b/i.test(text)?laterControl.exec(text):null)
  const key=match?.[1].toLowerCase()
  const control=key?controls[key]:null
  if(!control||!match)return null
  const [characteristic,kind]=control
  let tail=trimSeparator(text.slice(match.index+match[0].length)).replace(/^(?:TOL(?:ERANCE)?\.?)\s*[:=]?\s*/i,'')
  const value=number.exec(tail)
  if(!value&&!photoBox)return null
  const notes:string[]=[]
  const tolerance=value?Number(value[2].replace(',','.')):null
  const zone=value?(value[1]?'diameter':'plain'):null
  const datumRefs:string[]=[],modifierTokens:string[]=[]
  let lastDatum:string|undefined
  if(tolerance===null||tolerance<=0)notes.push('Tolerance value needs review.')
  if(value)tail=tail.slice(value[0].length)
  tail=trimSeparator(tail).replace(/^(?:RELATIVE TO\s+)?(?:DATUM(?:S)?\s*[:=]?\s*)/i,'')
  while(tail.length){
    tail=trimSeparator(tail)
    if(!tail)break
    const mod=modifier.exec(tail)
    if(mod){
      const mark=mod[0].toUpperCase()
      modifierTokens.push(lastDatum?`${lastDatum}: ${mark}`:mark)
      tail=tail.slice(mod[0].length)
      continue
    }
    const ref=datum.exec(tail)
    if(ref&&ref[0]!=='MM'&&ref[0]!=='IN'&&datumRefs.length<3){
      lastDatum=ref[2]?`${ref[1]}-${ref[2]}`:ref[1]
      datumRefs.push(lastDatum);tail=tail.slice(ref[0].length);continue
    }
    if(/^PER PAD\b/i.test(tail)){notes.push('Repeated application requires review.');break}
    notes.push(`Unparsed frame text: ${tail.slice(0,90)}`)
    break
  }
  if(notes.some(note=>note.startsWith('Unparsed'))&&!photoBox&&!/^REQ[-\s]\d+\b/i.test(text)&&!/^[\[|]|[│|]/.test(text))return null
  if(kind==='unsupported-fcf')notes.push('Characteristic recognized. Engineering verification is outside the supported subset.')
  return {characteristic,kind,tolerance:tolerance!==null&&Number.isFinite(tolerance)&&tolerance>0?tolerance:null,
    zone,datumRefs,modifierTokens,notes,unit:value?.[3]?(/^mm$/i.test(value[3])?'mm':'in'):undefined}
}

const right=(b:Bounds2)=>b[0]+b[2]
const cy=(b:Bounds2)=>b[1]+b[3]/2
export function encompassing(boxes:Bounds2[]):Bounds2 {
  const x=Math.min(...boxes.map(b=>b[0])),y=Math.min(...boxes.map(b=>b[1]))
  return [x,y,Math.max(...boxes.map(right))-x,Math.max(...boxes.map(b=>b[1]+b[3]))-y]
}

export function vectorGdtFrames(annotations:Annotation[]):GdtFrame[] {
  const byPage=new Map<number,Annotation[]>()
  for(const a of annotations){
    const row=byPage.get(a.page)??[]
    row.push(a);byPage.set(a.page,row)
  }
  const frames:GdtFrame[]=[]
  for(const entries of byPage.values()){
    const assigned=new Set<string>()
    const sorted=[...entries].sort((a,b)=>a.box[0]-b.box[0])
    for(const a of sorted){
      if(assigned.has(a.id)||!(startControl.test(a.raw.trim())||/^REQ[-\s]\d+\b/i.test(a.raw)))continue
      const line=[a];let rightEdge=right(a.box)
      for(const next of sorted){
        if(next===a||assigned.has(next.id)||next.box[0]<rightEdge-.002)continue
        if(next.box[0]-rightEdge>Math.max(.009,a.box[3]*2.1))break
        if(Math.abs(cy(next.box)-cy(a.box))>Math.max(.002,a.box[3]*.4))continue
        if(!/^[\s│|[\]Ø⌀∅.,\dA-ZⓂⓁⓈⓅⒻⓉ()\-]{1,28}$/i.test(next.raw))break
        if(/\b(?:REQ[-\s]\d|VIEW|NOTE|REV|SHEET)\b/i.test(next.raw))break
        line.push(next);rightEdge=right(next.box)
        if(line.length>=7)break
      }
      // Try the longest recoverable split row, then the original text item.
      for(let n=line.length;n>0;n--){
        const used=line.slice(0,n),raw=used.map(item=>item.raw).join(' ')
        const parsed=parseGdtText(raw)
        if(!parsed)continue
        frames.push({...parsed,source:'vector',annotation:{...a,id:`GDT-${a.id}`,raw,box:encompassing(used.map(item=>item.box)),type:'GD&T frame'}})
        for(const item of used)assigned.add(item.id)
        break
      }
    }
  }
  return frames
}
