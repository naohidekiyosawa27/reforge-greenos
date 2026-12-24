import {parseNC, type P} from './engine'
import {parseCncRmir} from './cncRmir'

type PreviewProfile = 'basic' | 'extended'
type ToolMotion = 'rapid' | 'linear' | 'arc' | 'tool change'
type PreviewState = 'RAPID' | 'TOOL_CHANGE' | 'UNKNOWN'

interface PreviewRecord {
  source_line: number
  motion: ToolMotion
  state: PreviewState
  from_mm: P
  to_mm: P
  feed_mm_min: number | null
  tool_number: number | null
  spindle_setpoint_rpm: number | null
  arc: {
    plane: 'G17' | 'G18' | 'G19'
    center_mm: P
    sweep_rad: number
    helical_delta_mm: number
    length_mm: number
  } | null
}

function toRecord(
  line: number, motion: ToolMotion, from: P, to: P, feed: number | null,
): PreviewRecord {
  const state = motion === 'rapid' ? 'RAPID' : motion === 'tool change' ? 'TOOL_CHANGE' : 'UNKNOWN'
  return {
    source_line: line, motion, state, from_mm: from, to_mm: to, feed_mm_min: feed,
    tool_number: null, spindle_setpoint_rpm: null, arc: null,
  }
}

function parsePreview(source: string, profile: PreviewProfile): PreviewRecord[] {
  if (profile === 'basic') {
    return parseNC(source).map(row => toRecord(
      row.line, row.motion === 'travel' ? 'rapid' : 'linear', row.from, row.to, row.feedMmMin,
    ))
  }
  return parseCncRmir(source).map(row => ({
    ...toRecord(row.sourceLine, row.motion, row.from, row.to, row.feedMmMin),
    tool_number: row.tool,
    spindle_setpoint_rpm: row.spindleRpm,
    arc: row.arc ? {
      plane: row.arc.plane, center_mm: row.arc.center, sweep_rad: row.arc.sweepRad,
      helical_delta_mm: row.arc.helicalDeltaMm, length_mm: row.arc.lengthMm,
    } : null,
  }))
}

export async function createNcPreview(source: string, profile: PreviewProfile) {
  const records = parsePreview(source, profile)
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))
  const sourceHash = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('')
  return {
    schema: 'reforge.rmir.nc-preview',
    schema_version: 1,
    scope: 'simulation_only',
    source: {format: 'gcode', encoding: 'utf-8', text: source, sha256: sourceHash},
    parser_profile: profile,
    frame: {id: 'PREVIEW_ORIGIN', origin_mm: [0, 0, 0], machine_transform: null},
    machine_profile_id: null,
    verification_status: 'unverified',
    records,
  } as const
}
