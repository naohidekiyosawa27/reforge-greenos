import cropModel from './ml/gdt-run/model.json'
import fieldModel from './ml/gdt-run/fields/model.json'
import {readGdtCell} from './designGdtCellModel'
import type {Bounds2} from './designContracts'
import {glyphMatcher,glyphSteps as steps,isDiameterGlyph,ring,type GlyphPoint as Point} from './designGdtShapes'

export type RasterGdtFrame = {
  /** Normalized x, y, width and height, measured from the top-left of the page. */
  box: [number, number, number, number]
  characteristic: string | null
  toleranceText: string | null
  datumRefs: string[]
  /** Pipe-delimited fields. A question mark represents an unread cell. */
  raw: string
  complete: boolean
  valueBoxes?:Bounds2[]
  stack?: {box:Bounds2; symbolBox:Bounds2; cells:Bounds2[]; values:(string|null)[]; learned:(string|null)[]; inkDiameter:boolean; row:number; total:number}
}

type Page = { width: number; height: number; gray: Uint8Array; paper: number; lineInk: number; glyphInk: number }
type Bounds = { left: number; top: number; right: number; bottom: number }
type Band = { start: number; end: number }
type Rail = Bounds
type Candidate = { bounds: Bounds; top: Rail; bottom: Rail; dividers: Band[] }

const midpoint = ({ start, end }: Band) => (start + end - 1) / 2
const widthOf = ({ left, right }: Bounds) => right - left
const heightOf = ({ top, bottom }: Bounds) => bottom - top

function toGray({ data, width, height }: ImageData): Page {
  const gray = new Uint8Array(width * height)
  const levels = new Uint32Array(256)
  let samples = 0
  for (let pixel = 0, i = 0; pixel < gray.length; pixel++, i += 4) {
    const luminance = (299 * data[i] + 587 * data[i + 1] + 114 * data[i + 2]) / 1000
    const value = Math.round(255 - (255 - luminance) * data[i + 3] / 255)
    gray[pixel] = value
    if (pixel % 17 === 0) {
      levels[value]++
      samples++
    }
  }
  let paper = 255
  let bright = 0
  for (; paper > 0; paper--) {
    bright += levels[paper]
    if (bright >= samples * .15) break
  }
  return { width, height, gray, paper, lineInk: Math.min(228, paper - 16), glyphInk: Math.min(200, paper - 36) }
}

function horizontalRails(page: Page, minWidth: number, maxWidth: number, gap: number): Rail[] {
  const { gray, width, height, lineInk } = page
  const rails: Rail[] = []
  let previous: Rail[] = []
  for (let y = 0; y < height; y++) {
    const runs: Rail[] = []
    let first = 0, last = -gap - 2, count = 0
    const endRun = () => {
      const span = last - first + 1
      if (span < minWidth || span > maxWidth || count < span * .79) return
      const rail = previous.find(p => p.bottom === y && y - p.top <= gap + 4
        && Math.abs(p.left - first) <= gap + 2 && Math.abs(p.right - last - 1) <= gap + 2)
      if (rail) {
        rail.left = Math.max(rail.left, first)
        rail.right = Math.min(rail.right, last + 1)
        rail.bottom = y + 1
        runs.push(rail)
      } else {
        const line = { left: first, right: last + 1, top: y, bottom: y + 1 }
        runs.push(line)
        rails.push(line)
      }
    }
    const offset = y * width
    for (let x = 0; x < width; x++) {
      if (gray[offset + x] >= lineInk) continue
      if (x - last > gap + 1) {
        endRun()
        first = x
        count = 0
      }
      last = x
      count++
    }
    endRun()
    previous = runs
  }
  return rails
}

function verticalDividers(page: Page, from: number, to: number, top: number, bottom: number): Band[] {
  const bands: Band[] = []
  let start = -1
  for (let x = from; x < to; x++) {
    let ink = 0
    for (let y = top; y < bottom; y++) ink += Number(page.gray[y * page.width + x] < page.lineInk)
    if (ink >= (bottom - top) * .72) {
      if (start < 0) start = x
    } else if (start >= 0) {
      bands.push({ start, end: x })
      start = -1
    }
  }
  if (start >= 0) bands.push({ start, end: to })
  return bands
}

function nearestDivider(dividers: Band[], x: number, slop: number): number {
  let index = -1
  let distance = slop + .5
  dividers.forEach((band, i) => {
    const offset = Math.abs(midpoint(band) - x)
    if (offset < distance) {
      index = i
      distance = offset
    }
  })
  return index
}

function joinRails(page: Page, top: Rail, bottom: Rail, gap: number): Candidate | null {
  const h = bottom.top - top.bottom + 1
  const left = Math.max(top.left, bottom.left)
  const right = Math.min(top.right, bottom.right)
  if (right - left < h * 1.46 || right - left > h * 11) return null
  const leftDiff = Math.abs(top.left - bottom.left)
  const rightDiff = Math.abs(top.right - bottom.right)
  const slop = Math.max(gap + 1, Math.ceil(h * .14))
  // A shared rail can extend past a shorter row in a stacked frame.
  if (Math.min(leftDiff, rightDiff) > slop || Math.max(leftDiff, rightDiff) > h * 2.1 + slop) return null

  const dividers = verticalDividers(page, Math.max(0, left - slop), Math.min(page.width, right + slop), top.bottom, bottom.top)
  const first = nearestDivider(dividers, left, slop)
  const last = nearestDivider(dividers, right - 1, slop)
  if (first < 0 || last - first < 2 || last - first > 5) return null
  const edges = dividers.slice(first, last + 1)
  if (edges.some(band => band.end - band.start > Math.max(3, h * .15))) return null
  const cellWidths = edges.slice(1).map((band, i) => (midpoint(band) - midpoint(edges[i])) / h)
  if (cellWidths[0] < .62 || cellWidths[0] > 1.62 || cellWidths[1] < .55 || cellWidths[1] > 5
    || cellWidths.slice(2).some(w => w < .46 || w > 2.3)) return null
  return { bounds: { left: edges[0].start, top: top.top, right: edges.at(-1)!.end, bottom: bottom.bottom }, top, bottom, dividers: edges }
}

// Pillow's bilinear reduction widens the triangle filter when shrinking the input.
function bilinearKernels(source: number, target: number) {
  const scale = source / target
  const support = Math.max(1, scale)
  return Array.from({ length: target }, (_, index) => {
    const center = (index + .5) * scale - .5
    const start = Math.max(0, Math.floor(center - support) + 1)
    const end = Math.min(source, Math.ceil(center + support))
    const weights = Array.from({ length: end - start }, (_, i) => 1 - Math.abs(start + i - center) / support)
    const sum = weights.reduce((a, b) => a + b, 0)
    return { start, weights: weights.map(weight => weight / sum) }
  })
}

function pixelFeatures(page: Page, bounds: Bounds, enhanceGlyph = false): Float64Array {
  const sizeX = 64, sizeY = 32, cellSize = 8, bins = 8
  const columns = sizeX / cellSize, cells = columns * sizeY / cellSize
  const pad = Math.max(1, Math.ceil(Math.min(widthOf(bounds), heightOf(bounds)) * .04))
  const paddedHeight = heightOf(bounds) + pad * 2
  const xKernels = bilinearKernels(widthOf(bounds) + pad * 2, sizeX)
  const yKernels = bilinearKernels(paddedHeight, sizeY)
  const rows = new Uint8Array(paddedHeight * sizeX)
  let contrast = 1
  if (enhanceGlyph && (heightOf(bounds) < 18 || page.paper < 245)) {
    let darkest = page.paper
    for (let y = bounds.top; y < bounds.bottom; y++) for (let x = bounds.left; x < bounds.right; x++) {
      darkest = Math.min(darkest, page.gray[y * page.width + x])
    }
    contrast = Math.min(1.6, 255 / Math.max(1, page.paper - darkest))
  }
  for (let y = 0; y < paddedHeight; y++) {
    const sourceY = bounds.top + y - pad
    for (let x = 0; x < sizeX; x++) {
      const { start, weights } = xKernels[x]
      let light = 0
      for (let i = 0; i < weights.length; i++) {
        const sourceX = bounds.left + start + i - pad
        const inside = sourceY >= bounds.top && sourceY < bounds.bottom && sourceX >= bounds.left && sourceX < bounds.right
        const gray = inside ? 255 - Math.max(0, page.paper - page.gray[sourceY * page.width + sourceX]) * contrast : 255
        light += gray * weights[i]
      }
      rows[y * sizeX + x] = Math.round(light)
    }
  }
  const ink = new Float64Array(sizeX * sizeY)
  for (let y = 0; y < sizeY; y++) {
    const { start, weights } = yKernels[y]
    for (let x = 0; x < sizeX; x++) {
      let light = 0
      for (let i = 0; i < weights.length; i++) light += rows[(start + i) * sizeX + x] * weights[i]
      ink[y * sizeX + x] = 1 - Math.round(light) / 255
    }
  }

  const features = new Float64Array(cells * (1 + bins))
  for (let y = 0; y < sizeY; y++) for (let x = 0; x < sizeX; x++) {
    const i = y * sizeX + x
    const cell = Math.floor(y / cellSize) * columns + Math.floor(x / cellSize)
    features[cell] += ink[i] / (cellSize * cellSize)
    const dx = (ink[x === sizeX - 1 ? i : i + 1] - ink[x === 0 ? i : i - 1]) / (x === 0 || x === sizeX - 1 ? 1 : 2)
    const dy = (ink[y === sizeY - 1 ? i : i + sizeX] - ink[y === 0 ? i : i - sizeX]) / (y === 0 || y === sizeY - 1 ? 1 : 2)
    const angle = Math.atan2(dy, dx)
    const bin = Math.floor((angle < 0 ? angle + Math.PI : angle) * bins / Math.PI) % bins
    features[cells + cell * bins + bin] += Math.hypot(dx, dy)
  }
  for (let cell = 0; cell < cells; cell++) {
    const start = cells + cell * bins
    const divisor = Math.hypot(...features.subarray(start, start + bins)) + .15
    for (let i = start; i < start + bins; i++) features[i] /= divisor
  }
  return features
}

function frameMargin(page: Page, bounds: Bounds): number {
  const { weights, mean, scale } = cropModel.pixels
  return pixelFeatures(page, bounds).reduce((score, value, i) => score + (value - mean[i]) / scale[i] * weights[i], 0)
}

function tightInk(page: Page, cell: Bounds): Bounds | null {
  let left = cell.right, top = cell.bottom, right = cell.left, bottom = cell.top
  for (let y = cell.top; y < cell.bottom; y++) for (let x = cell.left; x < cell.right; x++) {
    if (page.gray[y * page.width + x] >= page.glyphInk) continue
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x + 1)
    bottom = Math.max(bottom, y + 1)
  }
  return right > left && bottom > top ? { left, top, right, bottom } : null
}

function readToken(page: Page, glyph: Bounds | null, field: number, floor: number, gap: number): string | null {
  if (!glyph || heightOf(glyph) < 4 || widthOf(glyph) < 3) return null
  const model = fieldModel.fields[field]
  const features = pixelFeatures(page, glyph, true)
  const scores = new Float64Array(model.tokens.length)
  for (let i = 0; i < model.mean.length; i++) {
    const value = i < features.length ? features[i] : Math.log(widthOf(glyph) / heightOf(glyph))
    const standardized = (value - model.mean[i]) / model.scale[i]
    for (let token = 0; token < scores.length; token++) scores[token] += standardized * model.weights[i][token]
  }
  const rank = Array.from(scores.keys()).sort((a, b) => scores[b] - scores[a])
  const [best, next] = rank
  return scores[best] >= floor && scores[best] - scores[next] >= gap ? model.tokens[best].replace(/^\\u2300/, '⌀') : null
}

function toleranceHasGlyphs(page: Page, glyph: Bounds, token: string): boolean {
  const expected = Array.from(token)
  const decimal = expected.findIndex(c => c === '.' || c === ',')
  if (decimal < 0 || heightOf(glyph) < 9) return false
  const groups: Bounds[] = []
  let previous: Bounds | undefined
  for (let x = glyph.left; x < glyph.right; x++) {
    const column = tightInk(page, { ...glyph, left: x, right: x + 1 })
    if (!column) {
      previous = undefined
    } else if (previous) {
      previous.right = column.right
      previous.top = Math.min(previous.top, column.top)
      previous.bottom = Math.max(previous.bottom, column.bottom)
    } else {
      previous = column
      groups.push(column)
    }
  }
  if (groups.length !== expected.length) return false
  const mark = groups[decimal]
  const digits = groups.filter((_, i) => i !== decimal && expected[i] !== '⌀')
  const digitHeight = Math.max(...digits.map(heightOf))
  const baseline = Math.max(...digits.map(digit => digit.bottom))
  const below = (mark.bottom - baseline) / digitHeight
  return heightOf(mark) <= digitHeight * .50 && mark.top >= glyph.top + digitHeight * .53
    && (expected[decimal] === ',' ? below >= .06 : below <= .08)
    && groups.every((group, i) => i === decimal || heightOf(group) >= digitHeight * .72)
}

function readCandidate(page: Page, candidate: Candidate): RasterGdtFrame | null {
  const { bounds, top, bottom, dividers } = candidate
  const margin = frameMargin(page, bounds)
  if (margin < -.12) return null
  const inset = heightOf(bounds) >= 18 ? 1 : 0
  const cells = dividers.slice(1).map((band, i) => ({
    left: dividers[i].end + inset, right: band.start - inset,
    top: top.bottom + inset, bottom: bottom.top - inset,
  }))
  const glyphs = cells.map(cell=>tightInk(page,cell))
  const symbol = glyphs[0]
  const tolerance = glyphs[1]
  const symbolCellWidth = midpoint(dividers[1]) - midpoint(dividers[0])
  if (!symbol && !tolerance) return null
  if (symbol && (heightOf(symbol) > heightOf(bounds) * .83 || widthOf(symbol) > symbolCellWidth * .85)) return null
  const characteristic = readToken(page, symbol, 0, .56, .55)
  if (!characteristic && (margin <= 0 || !tolerance)) return null
  const token = readToken(page, tolerance, 1, .72, .62)
  const toleranceText = token && tolerance && toleranceHasGlyphs(page, tolerance, token) ? token : null
  const datum = glyphs.length === 3 ? readToken(page, glyphs[2], 2, .37, .74) : null
  const tokens = [characteristic, toleranceText, ...glyphs.slice(2).map((_, i) => i === 0 ? datum : null)]
  const needsDatum = characteristic === 'parallelism' || characteristic === 'perpendicularity'
  return {
    box: [bounds.left / page.width, bounds.top / page.height, widthOf(bounds) / page.width, heightOf(bounds) / page.height],
    characteristic, toleranceText, datumRefs: datum ? [datum] : [],
    raw: tokens.map(value => value ?? '?').join('|'),
    valueBoxes:cells.slice(1).map(cell=>normalized(page,cell)),
    complete: margin > 0 && tokens.every(Boolean) && (needsDatum ? datum !== null : glyphs.length === 2),
  }
}

const glyphInk=(page:Page,glyph:Bounds)=>(x:number,y:number)=>page.gray[(y+glyph.top)*page.width+x+glyph.left]<page.glyphInk

function sharedSymbol(page:Page,glyph:Bounds){
  const matches=glyphMatcher(widthOf(glyph),heightOf(glyph),glyphInk(page,glyph))
  if(!matches)return null
  const ratio=widthOf(glyph)/heightOf(glyph)
  if(ratio>=.79&&ratio<=1.27){
    const cross:Point[]=steps.flatMap(t=>[[t,.5],[.5,t]])
    for(const radius of [.27,.34,.40]){
      if(matches([...cross,...ring(radius)]))return 'position'
    }
  }
  if(ratio>=1.45&&ratio<=2.55){
    const profile:[number,number][]=steps.flatMap(t=>[[t,1],[.5-.47*Math.cos(t*Math.PI),1-Math.sin(t*Math.PI)]])
    if(matches(profile))return 'profile of a surface'
  }
  return null
}

function diameterCrop(page:Page,cell:Bounds,glyph:Bounds|null):Bounds|null{
  if(!glyph)return null
  let split=glyph.left
  while(split<glyph.right&&tightInk(page,{...glyph,left:split,right:split+1}))split++
  const mark=tightInk(page,{...glyph,right:split})
  if(!mark||split>=glyph.right-3||!isDiameterGlyph(widthOf(mark),heightOf(mark),glyphInk(page,mark)))return null
  return {...cell,left:split}
}

function rectifiedTolerance(page:Page,cell:Bounds){
  const glyph=tightInk(page,cell)
  if(!glyph)return
  const pieces:Bounds[]=[]
  let active:Bounds|undefined
  for(let x=glyph.left;x<glyph.right;x++){
    const column=tightInk(page,{...glyph,left:x,right:x+1})
    if(!column)active=undefined
    else if(active){active.right=x+1;active.top=Math.min(active.top,column.top);active.bottom=Math.max(active.bottom,column.bottom)}
    else{active=column;pieces.push(column)}
  }
  if(pieces.length<2)return
  const first=pieces[0],last=pieces.at(-1)!
  const diameterMatch=glyphMatcher(widthOf(first),heightOf(first),glyphInk(page,first))
  const diameter=widthOf(first)/heightOf(first)>.60&&widthOf(first)/heightOf(first)<1.35&&!!diameterMatch&&
    [.33,.38,.43].some(radius=>diameterMatch([...steps.map(t=>[.08+.84*t,1-t] as Point),
      ...ring(.47).map(([x,y])=>[x,.5+(y-.5)*radius/.47] as Point)]))
  const modifierMatch=glyphMatcher(widthOf(last),heightOf(last),glyphInk(page,last))
  const m:Point[]=[[.29,.76],[.29,.24],[.50,.66],[.71,.24],[.71,.76]]
  const strokes=m.slice(1).flatMap(([x,y],i)=>steps.map(t=>[m[i][0]+(x-m[i][0])*t,m[i][1]+(y-m[i][1])*t] as Point))
  const mmc=widthOf(last)/heightOf(last)>.75&&widthOf(last)/heightOf(last)<1.25&&!!modifierMatch&&modifierMatch([...ring(.47),...strokes])
  if(!diameter&&!mmc)return
  const numeric={...cell,left:diameter?first.right:cell.left,right:mmc?last.left:cell.right}
  const value=readGdtCell(page.gray,page.width,numeric,'numeric')
  if(!value)return
  return {value:(diameter?'⌀ ':'')+value+(mmc?' Ⓜ':''),diameter}
}

const normalized = (page:Page,{left,top,right,bottom}:Bounds):Bounds2 =>
  [left/page.width,top/page.height,(right-left)/page.width,(bottom-top)/page.height]

function stackRow(page:Page,top:Rail,bottom:Rail,divider:number,slop:number):Candidate|null {
  const h=bottom.top-top.bottom+1
  const right=Math.min(top.right,bottom.right)
  if(right-divider<h*.55||right-divider>h*10)return null
  const bands=verticalDividers(page,Math.max(0,Math.floor(divider-slop)),Math.min(page.width,right+slop),top.bottom,bottom.top)
  const first=nearestDivider(bands,divider,slop),last=nearestDivider(bands,right-1,slop)
  if(first<0||last-first<1||last-first>4)return null
  const dividers=bands.slice(first,last+1)
  if(dividers.some(b=>b.end-b.start>Math.max(3,h*.15)))return null
  const widths=dividers.slice(1).map((band,i)=>(midpoint(band)-midpoint(dividers[i]))/h)
  if(widths[0]<.55||widths[0]>5||widths.slice(1).some(w=>w<.46||w>2.3))return null
  return {top,bottom,dividers,bounds:{left:dividers[0].start,right:dividers.at(-1)!.end,top:top.top,bottom:bottom.bottom}}
}

function compositeFrames(page:Page,rails:Rail[],maxHeight:number,slop:number,localized:boolean):RasterGdtFrame[] {
  const frames:RasterGdtFrame[]=[]
  for(const [index,top] of rails.entries()){
    for(let middle=index+1;middle<rails.length;middle++){
      const separator=rails[middle],height=separator.top-top.bottom+1
      if(height>maxHeight)break
      const symbolWidth=separator.left-top.left
      if(height<7||symbolWidth<height*.61||symbolWidth>height*1.7)continue
      const divider=separator.left,slack=Math.max(slop,Math.round(height*.12))
      const first=stackRow(page,top,separator,divider,slack)
      if(!first)continue
      // The first internal rail starts at the tolerance cell. A rail crossing the
      // symbol cell at the same height is evidence of independent compartments.
      const closesSymbol=(r:Rail)=>Math.abs(r.left-top.left)<=slack&&r.right>=divider-slack
      if(rails.slice(Math.max(0,middle-16),middle+17).some(r=>Math.abs(r.top-separator.top)<=slop&&closesSymbol(r)))continue
      const rows=[first]
      let previous=separator
      for(let end=middle+1;end<rails.length&&rows.length<6;end++){
        const rail=rails[end],rowHeight=rail.top-previous.bottom+1
        if(rowHeight>height*1.38)break
        if(rowHeight<height*.70)continue
        const closes=closesSymbol(rail)
        if(!closes&&Math.abs(rail.left-divider)>slack)continue
        const row=stackRow(page,previous,rail,divider,slack)
        if(!row){if(closes)break;continue}
        if(localized&&closes&&row.bounds.right<top.right-slack)continue
        rows.push(row)
        if(!closes){previous=rail;continue}
        const walls=verticalDividers(page,Math.max(0,top.left-slack),Math.ceil(divider+slack+1),top.bottom,rail.top)
        const left=nearestDivider(walls,top.left,slack),right=nearestDivider(walls,divider,slack)
        if(left<0||right<=left)break
        const leftWall=walls[left],rightWall=walls[right]
        const all={left:leftWall.start,top:top.top,right:Math.max(...rows.map(r=>r.bounds.right)),bottom:rail.bottom}
        const symbolBox=normalized(page,{...all,right:rightWall.end})
        const symbol=tightInk(page,{left:leftWall.end+1,right:rightWall.start-1,top:top.bottom+1,bottom:rail.top-1})
        if(!symbol)break
        const characteristic=sharedSymbol(page,symbol)??readToken(page,symbol,0,.56,.55)
        for(const [index,row] of rows.entries()){
          const cells=row.dividers.slice(1).map((band,i)=>({
            left:row.dividers[i].end+1,right:band.start-1,top:row.top.bottom+1,bottom:row.bottom.top-1,
          }))
          const glyphs=cells.map(cell=>tightInk(page,cell))
          const diameter=diameterCrop(page,cells[0],glyphs[0])
          const rectified=localized?rectifiedTolerance(page,cells[0]):undefined
          const token=readToken(page,glyphs[0],1,.72,.62)
          const toleranceText=token&&glyphs[0]&&toleranceHasGlyphs(page,glyphs[0],token)?token:null
          const datums=glyphs.slice(1).map(glyph=>readToken(page,glyph,2,.37,.74))
          const values=[toleranceText,...datums]
          frames.push({box:normalized(page,row.bounds),characteristic,toleranceText,datumRefs:datums.filter(d=>d!==null),
            valueBoxes:cells.map((cell,i)=>normalized(page,i===0&&diameter?diameter:cell)),
            raw:[characteristic,...values].map(v=>v??'?').join('|'),complete:!!characteristic&&values.every(Boolean),
            stack:{box:normalized(page,all),symbolBox,cells:cells.map(cell=>normalized(page,cell)),
              values,learned:cells.map((cell,i)=>i===0&&rectified?rectified.value:readGdtCell(page.gray,page.width,i===0&&diameter?diameter:cell,i===0?'numeric':'datum')),
              inkDiameter:!!diameter||!!rectified?.diameter,row:index+1,total:rows.length}})
        }
        break
      }
    }
  }
  return frames
}

function sameBox(a: RasterGdtFrame['box'], b: RasterGdtFrame['box']): boolean {
  const x = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])
  const y = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1])
  return x > 0 && y > 0 && x * y > .72 * Math.max(a[2] * a[3], b[2] * b[3])
}

/** Find horizontal feature-control frames and read supported fields in top-left page coordinates. */
export function scanRasterGdt(image: ImageData,localized=false): RasterGdtFrame[] {
  if (image.width < 16 || image.height < 8) return []
  const page = toGray(image)
  const shortSide = Math.min(page.width, page.height)
  const minHeight = 7
  const maxHeight = Math.min(240, Math.max(30, Math.ceil(shortSide * (localized ? .85 : .07))))
  const gap = Math.max(1, Math.min(4, Math.round(shortSide / 1000)))
  const rails = horizontalRails(page, 13, maxHeight * 11, gap)
  const frames: RasterGdtFrame[] = compositeFrames(page,rails,maxHeight,gap+2,localized)
  for (let i = 0; i < rails.length; i++) {
    const top = rails[i]
    for (let j = i + 1; j < rails.length; j++) {
      const bottom = rails[j]
      const separation = bottom.top - top.bottom + 1
      if (separation > maxHeight) break
      if (separation < minHeight) continue
      const candidate = joinRails(page, top, bottom, gap)
      if (!candidate) continue
      const frame = readCandidate(page, candidate)
      if (!frame) continue
      const duplicate = frames.findIndex(other => !other.stack && sameBox(frame.box, other.box))
      if (duplicate < 0) frames.push(frame)
      else if (frame.complete && !frames[duplicate].complete) frames[duplicate] = frame
    }
  }
  return frames.sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0])
}
