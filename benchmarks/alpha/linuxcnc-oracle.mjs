import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename, dirname, join} from 'node:path'
import {createServer} from 'vite'

const fixtureFile = new URL('./nc-fixtures.json', import.meta.url)
const fixtures = JSON.parse(readFileSync(fixtureFile, 'utf8'))
const toleranceMm = 0.0013 // Canonical text rounds to 0.0001 in the active unit.
const toleranceRad = 0.002
const planes = {
  CANON_PLANE_XY: {code:'G17', axes:[0, 1, 2]},
  CANON_PLANE_XZ: {code:'G18', axes:[2, 0, 1]},
  CANON_PLANE_YZ: {code:'G19', axes:[1, 2, 0]},
}
const wslPrefix = process.env.REFORGE_RS274_WSL_PREFIX
const wsl = ['-d', process.env.REFORGE_RS274_WSL_DISTRO || 'Ubuntu-24.04', '--exec']
if (process.platform === 'win32' && !wslPrefix) {
  throw Error('Set REFORGE_RS274_WSL_PREFIX to the LinuxCNC and dependency extraction prefix ending in /usr.')
}
const tempParent = realpathSync(tmpdir())
const temp = mkdtempSync(join(tempParent, 'reforge-rs274-'))
const execOptions = {encoding:'utf8', timeout:20000, windowsHide:true}

function invoke(command, args) {
  const result = spawnSync(command, args, execOptions)
  if (result.error) throw result.error
  return result
}

function readCanonical(trace) {
  let at = [0, 0, 0]
  let unit = 1
  let plane = planes.CANON_PLANE_XY
  let feedMmMin = null
  let selected = null
  let tool = null
  let spindleRpm = null
  const rows = []
  for (const line of trace.split(/\r?\n/)) {
    const match = /^\s*\d+\s+N\S+\s+([A-Z_]+)\((.*)\)$/.exec(line)
    if (!match) continue
    const [, command, args] = match
    const values = args.split(',').map(Number)
    if (command === 'PROGRAM_END') break
    if (command === 'USE_LENGTH_UNITS') {
      assert.ok(['CANON_UNITS_MM', 'CANON_UNITS_INCHES'].includes(args))
      unit = args === 'CANON_UNITS_INCHES' ? 25.4 : 1
    } else if (command === 'SELECT_PLANE') {
      plane = planes[args]
      assert.ok(plane, args)
    } else if (command === 'SET_FEED_RATE') {
      feedMmMin = values[0] * unit
    } else if (command === 'SET_SPINDLE_SPEED') {
      spindleRpm = values[1]
    } else if (command === 'SELECT_TOOL') {
      selected = values[0]
    } else if (command === 'CHANGE_TOOL') {
      assert.ok(selected !== null && values[0] > 0, 'expected a populated tool-table pocket')
      tool = selected
      rows.push({motion:'tool change', from:at, to:at, tool, spindleRpm, feedMmMin:null})
    } else if (command === 'STRAIGHT_TRAVERSE' || command === 'STRAIGHT_FEED') {
      const motion = command === 'STRAIGHT_TRAVERSE' ? 'rapid' : 'linear'
      const to = values.slice(0, 3).map(value => value * unit)
      rows.push({motion, from:at, to, tool, spindleRpm, feedMmMin:motion === 'rapid' ? null : feedMmMin})
      at = to
    } else if (command === 'ARC_FEED') {
      const [a, b, c] = plane.axes
      const [endA, endB, centerA, centerB, rotation, endC] = values
      assert.equal(Math.abs(rotation), 1, 'only single-turn center-format arcs belong to this corpus')
      const to = [...at]
      const center = [...at]
      to[a] = endA * unit
      to[b] = endB * unit
      to[c] = endC * unit
      center[a] = centerA * unit
      center[b] = centerB * unit
      const start = Math.atan2(at[b] - center[b], at[a] - center[a])
      const end = Math.atan2(to[b] - center[b], to[a] - center[a])
      const coincident = Math.hypot(to[a] - at[a], to[b] - at[b]) <= toleranceMm
      const turn = 2 * Math.PI
      const angle = coincident ? turn : ((Math.sign(rotation) * (end - start)) % turn + turn) % turn
      const delta = to[c] - at[c]
      const lengthMm = Math.hypot(Math.hypot(at[a] - center[a], at[b] - center[b]) * angle, delta)
      rows.push({motion:'arc', from:at, to, tool, spindleRpm, feedMmMin,
        arc:{plane:plane.code, center, sweepRad:Math.sign(rotation) * angle, lengthMm, helicalDeltaMm:delta}})
      at = to
    }
  }
  assert.ok(rows.length, 'no canonical motion events')
  return rows
}

function checkRecords(actual, expected, profile) {
  const metric = (value, reference, field, tolerance = toleranceMm) => {
    if (reference === null) assert.equal(value, null, field)
    else assert.ok(Number.isFinite(value) && Math.abs(value - reference) <= tolerance,
      field + ' expected ' + reference + ', got ' + value)
  }
  const point = (value, reference, field) => reference.forEach((coordinate, axis) =>
    metric(value[axis], coordinate, field + ' axis ' + axis))
  assert.equal(actual.length, expected.length, 'motion count')
  for (const [index, reference] of expected.entries()) {
    const row = actual[index]
    const field = 'motion ' + (index + 1) + ' '
    assert.equal(row.motion === 'travel' ? 'rapid' : row.motion, reference.motion, field + 'type')
    point(row.from, reference.from, field + 'from')
    point(row.to, reference.to, field + 'to')
    metric(row.feedMmMin, reference.feedMmMin, field + 'feed in mm/min')
    if (profile === 'extended') {
      assert.equal(row.tool, reference.tool, field + 'tool')
      metric(row.spindleRpm, reference.spindleRpm, field + 'spindle setpoint')
    }
    if (reference.arc) {
      assert.equal(row.arc.plane, reference.arc.plane, field + 'plane')
      point(row.arc.center, reference.arc.center, field + 'center')
      metric(row.arc.sweepRad, reference.arc.sweepRad, field + 'signed sweep', toleranceRad)
      metric(row.arc.helicalDeltaMm, reference.arc.helicalDeltaMm, field + 'helical delta')
      metric(row.arc.lengthMm, reference.arc.lengthMm, field + 'arc length', 0.01)
    }
  }
}

let server
try {
  let linuxTemp = temp
  if (wslPrefix) {
    const translated = invoke('wsl.exe', [...wsl, 'wslpath', '-a', temp])
    assert.equal(translated.status, 0, translated.stderr)
    linuxTemp = translated.stdout.trim()
  }
  writeFileSync(join(temp, 'tools.tbl'), 'T3 P3 Z0 D0 ; Synthetic table\n')
  const runOracle = source => {
    // M2 is required by the reference runner and is outside the GreenOS preview input.
    writeFileSync(join(temp, 'program.ngc'), source.replace(/\r\n/g, '\n') + '\nM2\n')
    writeFileSync(join(temp, 'params.var'), '5220\t1.000000\n')
    const args = ['-g', '-t', linuxTemp + '/tools.tbl', '-v', linuxTemp + '/params.var', linuxTemp + '/program.ngc']
    if (!wslPrefix) return invoke(process.env.REFORGE_RS274_BIN || 'rs274', args)
    return invoke('wsl.exe', [...wsl, 'env',
      'LD_LIBRARY_PATH=' + wslPrefix + '/lib:' + wslPrefix + '/lib/x86_64-linux-gnu',
      'PYTHONHOME=' + wslPrefix, wslPrefix + '/bin/rs274', ...args])
  }
  server = await createServer({
    server:{middlewareMode:true, ws:false},
    optimizeDeps:{noDiscovery:true, include:[]},
    appType:'custom',
  })
  const {parseNC} = await server.ssrLoadModule('/engine.ts')
  const {parseCncRmir} = await server.ssrLoadModule('/cncRmir.ts')
  const parsers = {basic:parseNC, extended:parseCncRmir}
  const results = []
  for (const fixture of fixtures.supported) {
    const observed = runOracle(fixture.source)
    for (const profile of fixture.profiles) {
      try {
        assert.equal(observed.status, 0, observed.stderr || observed.stdout)
        const reference = readCanonical(observed.stdout)
        checkRecords(parsers[profile](fixture.source), reference, profile)
        results.push({id:fixture.id, profile, passed:true, events:reference.length})
      } catch (error) {
        results.push({id:fixture.id, profile, passed:false, detail:error.message})
      }
    }
  }
  const report = {
    fixtureVersion:fixtures.version,
    fixtureSha256:createHash('sha256').update(readFileSync(fixtureFile)).digest('hex'),
    parserSha256:Object.fromEntries(['engine.ts', 'cncRmir.ts'].map(name => [
      name, createHash('sha256').update(readFileSync(new URL('../../' + name, import.meta.url))).digest('hex'),
    ])),
    reference:process.env.REFORGE_RS274_REFERENCE || 'LinuxCNC rs274 batch interpreter',
    scope:'Synthetic supported fixtures, zero offsets, no motion controller',
    canonicalTolerance:{lengthMm:toleranceMm, feedMmMin:toleranceMm, arcSweepRad:toleranceRad, arcLengthMm:0.01},
    programs:fixtures.supported.length,
    checks:results.length,
    passed:results.filter(result => result.passed).length,
    results,
  }
  console.log(JSON.stringify(report, null, 2))
  if (report.passed !== report.checks) process.exitCode = 1
} finally {
  await server?.close()
  const resolved = realpathSync(temp)
  assert.equal(dirname(resolved), tempParent)
  assert.match(basename(resolved), /^reforge-rs274-/)
  rmSync(resolved, {recursive:true})
}
