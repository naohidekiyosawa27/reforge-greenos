type Point = [number, number]
type Quad = [Point, Point, Point, Point]

export type RasterDatumBox = {
  /** Normalized x, y, width and height of the quad's axis-aligned bounds. */
  box: [number, number, number, number]
  /** Normalized corners in reading order: top left, top right, bottom right, bottom left. */
  quad: Quad
}

type Raster = { width: number; height: number; ink: Uint8Array }
type Line = { point: Point; dx: number; dy: number }

const cross = (ax: number, ay: number, bx: number, by: number) => ax * by - ay * bx
const turn = (a: Point, b: Point, c: Point) => cross(b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1])
const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1])

function rasterize({ data, width, height }: ImageData): Raster {
  const ink = new Uint8Array(width * height)
  const histogram = new Uint32Array(256)
  for (let p = 0, i = 0; p < ink.length; p++, i += 4) {
    const luminance = (299 * data[i] + 587 * data[i + 1] + 114 * data[i + 2]) / 1000
    const gray = Math.round(255 - (255 - luminance) * data[i + 3] / 255)
    ink[p] = gray
    if (p % 17 === 0) histogram[gray]++
  }
  let paper = 255, bright = 0
  for (; paper > 0; paper--) {
    bright += histogram[paper]
    if (bright >= Math.ceil(ink.length / 17) * .15) break
  }
  const threshold = Math.min(228, paper - 16)
  for (let p = 0; p < ink.length; p++) ink[p] = Number(ink[p] < threshold)
  return { width, height, ink }
}

function isInk({ width, height, ink }: Raster, x: number, y: number): boolean {
  x = Math.round(x)
  y = Math.round(y)
  return x >= 0 && x < width && y >= 0 && y < height && ink[y * width + x] === 1
}

function convexHull(points: Point[]): Point[] {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (ordered: Point[]) => {
    const hull: Point[] = []
    for (const p of ordered) {
      while (hull.length >= 2 && turn(hull[hull.length - 2], hull[hull.length - 1], p) <= 0) hull.pop()
      hull.push(p)
    }
    hull.pop()
    return hull
  }
  return half(points).concat(half(points.reverse()))
}

function fitQuad(hull: Point[]): Quad | null {
  const corners = hull.slice()
  while (corners.length > 4) {
    let smallest = Infinity, index = 0
    for (let i = 0; i < corners.length; i++) {
      const area = turn(corners[(i + corners.length - 1) % corners.length], corners[i], corners[(i + 1) % corners.length])
      if (area < smallest) {
        smallest = area
        index = i
      }
    }
    corners.splice(index, 1)
  }
  if (corners.length !== 4) return null
  const [a, b, c, d] = corners
  const u = distance(a, b), v = distance(a, d)
  if (Math.min(u, v) < 4 || Math.max(u, v) > Math.min(u, v) * 1.85) return null
  if (turn(a, b, d) < u * v * .55) return null
  if (Math.hypot(a[0] + c[0] - b[0] - d[0], a[1] + c[1] - b[1] - d[1]) > Math.max(3.5, Math.min(u, v) * .15)) return null
  const quadArea = turn(a, b, c) + turn(a, c, d)
  const hullArea = hull.reduce((area, p, i) => area + turn(hull[0], p, hull[(i + 1) % hull.length]), 0)
  // At low DPI a single antialiased pixel can cut off a substantial part of a corner.
  return quadArea >= hullArea * .88 - Math.max(u, v) * 1.4 ? [a, b, c, d] : null
}

// Fit the stroke center from the paper side so the returned crop includes the full opening.
function fitEdge(page: Raster, a: Point, b: Point): Line | null {
  const length = distance(a, b)
  const dx = (b[0] - a[0]) / length, dy = (b[1] - a[1]) / length
  const reach = Math.max(2, length * .13)
  const samples = Math.max(5, Math.ceil(length * .7))
  let count = 0, sumT = 0, sumTT = 0, sumOffset = 0, sumProduct = 0
  for (let i = 0; i < samples; i++) {
    const t = length * (.15 + .7 * (i + .5) / samples)
    const x = a[0] + dx * t, y = a[1] + dy * t
    let start = 0
    while (start <= reach && !isInk(page, x + dy * start, y - dx * start)) start += .5
    if (start > reach) continue
    let end = start + .5
    while (end <= reach && isInk(page, x + dy * end, y - dx * end)) end += .5
    const offset = (start + end - .5) / 2
    count++
    sumT += t
    sumTT += t * t
    sumOffset += offset
    sumProduct += t * offset
  }
  if (count < samples * .8) return null
  const slope = (count * sumProduct - sumT * sumOffset) / (count * sumTT - sumT * sumT)
  const offset = (sumOffset - slope * sumT) / count
  return { point: [a[0] + dy * offset, a[1] - dx * offset], dx: dx + dy * slope, dy: dy - dx * slope }
}

function intersect(a: Line, b: Line): Point {
  const t = cross(b.point[0] - a.point[0], b.point[1] - a.point[1], b.dx, b.dy) / cross(a.dx, a.dy, b.dx, b.dy)
  return [a.point[0] + t * a.dx, a.point[1] + t * a.dy]
}

function extendsPast(page: Raster, from: Point, through: Point): boolean {
  const length = distance(from, through)
  const dx = (through[0] - from[0]) / length, dy = (through[1] - from[1]) / length
  let hits = 0
  for (let i = 0; i < 8; i++) {
    const t = Math.max(2, length * .16) + length * .045 * i
    const x = through[0] + t * dx, y = through[1] + t * dy
    if (isInk(page, x, y) || isInk(page, x + dy, y - dx) || isInk(page, x - dy, y + dx)) hits++
  }
  return hits >= 6
}

function sideHasLeader(page: Raster, a: Point, b: Point, oppositeA: Point, oppositeB: Point): boolean {
  for (const fraction of [.3, .4, .5, .6, .7]) {
    const edge: Point = [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction]
    const other: Point = [
      oppositeA[0] + (oppositeB[0] - oppositeA[0]) * fraction,
      oppositeA[1] + (oppositeB[1] - oppositeA[1]) * fraction,
    ]
    // For two similar slopes, an oblique leader entering from the left gives a reading axis.
    if (other[0] - edge[0] > distance(edge, other) * .5 && extendsPast(page, other, edge)) return true
  }
  return false
}

function readOrder(page: Raster, quad: Quad, left: number, top: number, right: number, bottom: number): Quad | null {
  const [a, b, c, d] = quad
  const ux = b[0] - a[0], uy = b[1] - a[1], vx = d[0] - a[0], vy = d[1] - a[1]
  const determinant = cross(ux, uy, vx, vy)
  let samples = 0, hits = 0, uMin = 1, vMin = 1, uMax = 0, vMax = 0
  for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
    const u = cross(x - a[0], y - a[1], vx, vy) / determinant
    const v = cross(ux, uy, x - a[0], y - a[1]) / determinant
    if (u < .14 || u > .86 || v < .14 || v > .86) continue
    samples++
    if (!isInk(page, x, y)) continue
    hits++
    uMin = Math.min(uMin, u)
    uMax = Math.max(uMax, u)
    vMin = Math.min(vMin, v)
    vMax = Math.max(vMax, v)
  }
  if (hits < Math.max(3, samples * .025) || hits > samples * .65) return null
  const uLength = Math.hypot(ux, uy), vLength = Math.hypot(vx, vy)
  const uHorizontal = Math.abs(ux) / uLength, vHorizontal = Math.abs(vx) / vLength
  let uIsTop = uHorizontal > vHorizontal
  if (Math.abs(uHorizontal - vHorizontal) <= .16) {
    const uLeader = sideHasLeader(page, a, d, b, c) || sideHasLeader(page, b, c, a, d)
    const vLeader = sideHasLeader(page, a, b, d, c) || sideHasLeader(page, d, c, a, b)
    uIsTop = uLeader === vLeader
      ? (vMax - vMin) * vLength >= (uMax - uMin) * uLength
      : uLeader
  }
  const first = uIsTop ? (ux >= 0 ? 0 : 2) : (vx >= 0 ? 1 : 3)
  return [quad[first], quad[(first + 1) % 4], quad[(first + 2) % 4], quad[(first + 3) % 4]]
}

/** Propose isolated, letter-sized datum cells with an affine crop for OCR. */
export function scanDatumBoxes(image: ImageData): RasterDatumBox[] {
  const { width, height } = image
  if (width < 8 || height < 8) return []
  const page = rasterize(image)
  const maxSide = Math.max(32, Math.round(Math.min(width, height) * .09))
  const visited = page.ink.slice()
  const queue = new Int32Array(width * height)
  const results: RasterDatumBox[] = []
  // A 4-connected paper fill preserves seals made by diagonal ink. The exterior and
  // the paper inside letter counters are eliminated by the size and interior checks.
  for (let seed = 0; seed < visited.length; seed++) {
    if (visited[seed]) continue
    visited[seed] = 1
    queue[0] = seed
    let end = 1, left = width, top = height, right = 0, bottom = 0
    for (let head = 0; head < end; head++) {
      const p = queue[head]
      const x = p % width, y = (p - x) / width
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
      if (x > 0 && !visited[p - 1]) { visited[p - 1] = 1; queue[end++] = p - 1 }
      if (x + 1 < width && !visited[p + 1]) { visited[p + 1] = 1; queue[end++] = p + 1 }
      if (y > 0 && !visited[p - width]) { visited[p - width] = 1; queue[end++] = p - width }
      if (y + 1 < height && !visited[p + width]) { visited[p + width] = 1; queue[end++] = p + width }
    }
    const w = right - left + 1, h = bottom - top + 1
    if (left === 0 || top === 0 || right === width - 1 || bottom === height - 1) continue
    if (Math.min(w, h) < 5 || Math.max(w, h) > 2 * maxSide || end < Math.max(16, w * h * .23)) continue
    const rowLeft = new Int32Array(h).fill(width), rowRight = new Int32Array(h).fill(-1)
    for (let i = 0; i < end; i++) {
      const p = queue[i], x = p % width, row = (p - x) / width - top
      rowLeft[row] = Math.min(rowLeft[row], x)
      rowRight[row] = Math.max(rowRight[row], x)
    }
    const points: Point[] = []
    for (let row = 0; row < h; row++) {
      points.push([rowLeft[row], top + row])
      if (rowRight[row] > rowLeft[row]) points.push([rowRight[row], top + row])
    }
    const opening = fitQuad(convexHull(points))
    if (!opening || opening.some((p, i) => distance(p, opening[(i + 1) % 4]) > maxSide)) continue
    const lines = opening.map((p, i) => fitEdge(page, p, opening[(i + 1) % 4]))
    const [a, b, c, d] = lines
    if (!a || !b || !c || !d) continue
    const frame: Quad = [intersect(d, a), intersect(a, b), intersect(b, c), intersect(c, d)]
    if (frame.some(([x, y], i) => !Number.isFinite(x + y) || x < 0 || x >= width || y < 0 || y >= height
      || distance(frame[i], opening[i]) > Math.max(3, Math.min(w, h) * .18))) continue
    // Both rails continuing across a side indicate a shared FCF wall. A datum leader can touch a single side.
    if (frame.some((p, i) => extendsPast(page, frame[(i + 3) % 4], p)
      && extendsPast(page, frame[(i + 2) % 4], frame[(i + 1) % 4]))) continue
    const ordered = readOrder(page, frame, left, top, right, bottom)
    if (!ordered) continue
    const normalize = ([x, y]: Point): Point => [(x + .5) / width, (y + .5) / height]
    const quad: Quad = [normalize(ordered[0]), normalize(ordered[1]), normalize(ordered[2]), normalize(ordered[3])]
    const xs = quad.map(p => p[0]), ys = quad.map(p => p[1])
    const x = Math.min(...xs), y = Math.min(...ys)
    results.push({ box: [x, y, Math.max(...xs) - x, Math.max(...ys) - y], quad })
  }
  return results.sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0])
}
