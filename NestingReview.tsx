import {useEffect, useRef, useState} from 'react'
import {Download} from 'lucide-react'
import {translateInterface, type Language} from './locale'
import fixtures from './benchmarks/alpha/planning/fixtures.json'
import research from './benchmarks/alpha/planning/reference-results.json'
import './nestingReview.css'

type Point = number[]
type Placement = [partId: string, x: number, y: number, angle: number]
type Fixture = (typeof fixtures.nesting)[number]
type SheetFixture = Pick<Fixture, 'sheet_mm' | 'margin_mm'> & {
  parts: {id: string; shell: Point[]; holes?: Point[][]}[]
}

const fixtureLabels: Record<string, string> = {
  'clearance-and-margin': 'Clearance and edge margin',
  'rotation-required': 'Rotation required',
  'concave-notch': 'Concave notch',
  'hole-clearance': 'Hole clearance',
  'diagonal-contact': 'Diagonal contact',
  'oversize': 'Oversize part',
}

const colors = ['#a5bec4', '#a9a5c7', '#c3ad91']
const partColor = (index: number) => colors[index % colors.length]

// Both benchmark layouts anchor the rotated part at its lower-left bounding corner.
function turn([x, y]: Point, angle: number): Point {
  switch (angle) {
    case 0: return [x, y]
    case 90: return [-y, x]
    case 180: return [-x, -y]
    case 270: return [y, -x]
    default: throw new Error('Unexpected nesting fixture rotation')
  }
}

function Sheet({fixture, layout, label, selected}: {
  fixture: SheetFixture
  layout: {placements: (string | number)[][]}
  label: string
  selected: string | null
}) {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const node = canvas.current
    const context = node?.getContext('2d')
    if (!node || !context) return
    const [width, height] = fixture.sheet_mm
    const scale = Math.min((node.width - 62) / width, (node.height - 62) / height)
    const sheetWidth = width * scale
    const sheetHeight = height * scale
    const left = (node.width - sheetWidth) / 2
    const top = (node.height - sheetHeight) / 2
    context.fillStyle = '#101214'
    context.fillRect(0, 0, node.width, node.height)
    context.fillStyle = '#25292d'
    context.fillRect(left, top, sheetWidth, sheetHeight)
    context.strokeStyle = '#969da4'
    context.lineWidth = 2
    context.strokeRect(left, top, sheetWidth, sheetHeight)
    if (fixture.margin_mm > 0) {
      const inset = fixture.margin_mm * scale
      context.setLineDash([6, 5])
      context.strokeRect(left + inset, top + inset, sheetWidth - 2 * inset, sheetHeight - 2 * inset)
      context.setLineDash([])
    }

    for (const [id, x, y, angle] of layout.placements as Placement[]) {
      const index = fixture.parts.findIndex(part => part.id === id)
      const part = fixture.parts[index]
      if (!part) continue
      const outline = part.shell.map(vertex => turn(vertex, angle))
      const offsetX = x - Math.min(...outline.map(vertex => vertex[0]))
      const offsetY = y - Math.min(...outline.map(vertex => vertex[1]))
      const path = new Path2D()
      const trace = (points: Point[]) => {
        points.forEach(([u, v], point) => {
          const px = left + (u + offsetX) * scale
          const py = top + sheetHeight - (v + offsetY) * scale
          if (point === 0) path.moveTo(px, py)
          else path.lineTo(px, py)
        })
        path.closePath()
      }
      trace(outline)
      for (const hole of part.holes ?? []) trace(hole.map(vertex => turn(vertex, angle)))
      context.globalAlpha = selected && id !== selected ? 0.48 : 1
      context.fillStyle = partColor(index)
      context.strokeStyle = selected === id ? '#ffffff' : '#111315'
      context.lineWidth = selected === id ? 3 : 1.6
      context.fill(path, 'evenodd')
      context.stroke(path)
      context.globalAlpha = 1
    }
  }, [fixture, layout, selected])

  return <canvas ref={canvas} className="nesting-sheet" width={800} height={510} role="img" aria-label={label}/>
}

function saveEvidence(fixture: Fixture, result: (typeof research.nesting)[number]) {
  const json = {
    scope: 'synthetic_nesting_benchmark',
    review_only: true,
    fixture_version: research.fixture_version,
    fixture_collection_sha256: research.fixture_sha256,
    benchmark_source_sha256: research.source_sha256,
    environment: research.environment,
    fixture,
    result,
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify(json, null, 2)], {type: 'application/json'}))
  const link = document.createElement('a')
  link.href = url
  link.download = `reforge-nesting-${fixture.id}.json`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function NestingReview({language}: {language: Language}) {
  const t = (key: string) => translateInterface(language, key)
  const [id, setId] = useState('concave-notch')
  const [selected, setSelected] = useState<string | null>(null)
  const fixture = fixtures.nesting.find(entry => entry.id === id)
  const result = research.nesting.find(entry => entry.id === id)
  if (!fixture || !result) return null

  const formatter = new Intl.NumberFormat(language, {maximumFractionDigits: 1})
  const number = (value: number) => formatter.format(value)
  const delta = result.cp_sat.sheet_utilization_percent - result.first_fit.sheet_utilization_percent
  const [sheetWidth, sheetHeight] = fixture.sheet_mm
  const layouts = [
    {name: 'First-fit baseline', layout: result.first_fit},
    {name: 'CP-SAT candidate', layout: result.cp_sat},
  ]
  return <section className="panel pad nesting-review" aria-labelledby="nesting-review-title">
    <div className="nesting-head">
      <div>
        <h2 id="nesting-review-title">{t('Nesting benchmark')}</h2>
        <p>{t('Recorded results for synthetic layouts on a fixed placement grid.')}</p>
      </div>
      <button className="outline" type="button" onClick={() => saveEvidence(fixture, result)}>
        <Download size={15}/>{t('Export nesting evidence')}
      </button>
    </div>
    <div className="nesting-controls">
      <label className="field">
        {t('Nesting fixture')}
        <select value={id} onChange={event => {setId(event.target.value); setSelected(null)}}>
          {fixtures.nesting.map(entry => <option key={entry.id} value={entry.id}>{t(fixtureLabels[entry.id] ?? entry.id)}</option>)}
        </select>
      </label>
      <dl className="nesting-conditions">
        <div><dt>{t('Sheet')}</dt><dd>{sheetWidth} × {sheetHeight} mm</dd></div>
        <div><dt>{t('Placement grid')}</dt><dd>{number(fixture.step_mm)} mm</dd></div>
        <div><dt>{t('Edge margin')}</dt><dd>{number(fixture.margin_mm)} mm</dd></div>
        <div><dt>{t('Minimum part gap')}</dt><dd>{number(fixture.kerf_mm + fixture.web_mm)} mm</dd></div>
      </dl>
    </div>
    <div className="nesting-layouts">
      {layouts.map(({name, layout}) => {
        const placement = (layout.placements as Placement[]).find(entry => entry[0] === selected)
        return <div className="nesting-layout" key={name} role="group" aria-label={t(name)}>
          <div className="nesting-layout-header">
            <h3>{t(name)}</h3>
            <strong>{number(layout.sheet_utilization_percent)}%</strong>
          </div>
          <Sheet fixture={fixture} layout={layout} label={t(name) + ' · ' + t('Sheet layout')} selected={selected}/>
          <div className="nesting-layout-notes">
            <span>{t('Placed area')} <b>{number(layout.placed_area_mm2)} mm²</b></span>
            <span>{t('Parts placed')} <b>{layout.placements.length} / {fixture.parts.length}</b></span>
            <span>{t('Unplaced')} <b>{layout.unplaced.join(', ') || t('None')}</b></span>
          </div>
          {selected && <div className="nesting-part-position">
            {selected} · {placement ? `(${number(placement[1])}, ${number(placement[2])}) mm · ${placement[3]}°` : t('Unplaced')}
          </div>}
        </div>
      })}
    </div>
    <div className="nesting-summary">
      <div className="nesting-parts" role="group" aria-label={t('Highlight part')}>
        <span>{t('Highlight part')}</span>
        {fixture.parts.map((part, index) => <button key={part.id} className="compact" type="button" aria-pressed={selected === part.id}
          onClick={() => setSelected(selected === part.id ? null : part.id)}>
          <span className="nesting-swatch" style={{backgroundColor: partColor(index)}}/>{part.id}
        </button>)}
      </div>
      <small>{t('Utilization change')} <b>{delta > 0 ? '+' : ''}{number(delta)} pp</b> · {t('CP-SAT grid status')} <b>{result.solver_status}</b></small>
    </div>
  </section>
}
