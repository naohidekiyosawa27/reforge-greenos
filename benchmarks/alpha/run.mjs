import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createServer } from 'vite'

const server = await createServer({
  server: { middlewareMode: true, ws: false },
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: 'custom',
})

const cases = JSON.parse(readFileSync(new URL('./nc-fixtures.json', import.meta.url), 'utf8'))
const tolerance = 1e-8
const checkNumber = (actual, expected, detail) =>
  assert.ok(typeof actual === 'number' && Math.abs(actual - expected) <= tolerance, detail)
const checkPoint = (actual, expected, detail) => {
  assert.equal(actual.length, expected.length, detail)
  expected.forEach((n, i) => checkNumber(actual[i], n, detail))
}

function checkRecords(records, expectations) {
  assert.equal(records.length, expectations.length)
  let prior = [0, 0, 0]
  for (const [index, expected] of expectations.entries()) {
    const row = records[index]
    checkPoint(row.from, prior, 'start point')
    checkPoint(row.to, expected.to, 'end point')
    assert.equal(row.line ?? row.sourceLine, expected.line)
    assert.equal(row.motion === 'travel' ? 'rapid' : row.motion, expected.motion)
    if (expected.feed === null) assert.equal(row.feedMmMin, null)
    else checkNumber(row.feedMmMin, expected.feed, 'feed')
    if ('tool' in expected) assert.equal(row.tool, expected.tool)
    if ('rpm' in expected) assert.equal(row.spindleRpm, expected.rpm)
    if (expected.arc) {
      assert.equal(row.arc.plane, expected.arc.plane)
      checkPoint(row.arc.center, expected.arc.center, 'arc center')
      checkNumber(row.arc.sweepRad, expected.arc.sweep * Math.PI, 'signed arc sweep')
      checkNumber(row.arc.lengthMm, Math.hypot(expected.arc.radius * expected.arc.sweep * Math.PI,
        expected.arc.delta), 'analytical arc length')
    }
    prior = expected.to
  }
}

const hash = path => createHash('sha256').update(readFileSync(new URL(path, import.meta.url))).digest('hex')

try {
  const {parseNC, demo, route, optimize} = await server.ssrLoadModule('/engine.ts')
  const {parseCncRmir} = await server.ssrLoadModule('/cncRmir.ts')
  const {verifyRun} = await server.ssrLoadModule('/audit.ts')
  const {energyKWh} = await server.ssrLoadModule('/cncPhysics.ts')
  const parsers = {basic: parseNC, extended: parseCncRmir}
  const results = []
  const run = (id, kind, task) => {
    try {
      const value = task()
      results.push({id, kind, passed: true, ...(value ?? {})})
    } catch (error) {
      results.push({id, kind, passed: false, detail: error.message})
    }
  }
  for (const item of cases.supported) {
    for (const profile of item.profiles) {
      run(item.id + ' / ' + profile, 'supported', () => checkRecords(parsers[profile](item.source), item.records))
    }
  }
  for (const item of cases.rejected) {
    for (const profile of item.profiles) {
      run(item.id + ' / ' + profile, 'rejected', () => {
        assert.throws(() => parsers[profile](item.source), new RegExp(item.diagnostic[profile], 'i'))
      })
    }
  }
  for (const process of ['Milling', 'Lathe', 'Laser', 'Welding']) {
    run(process, 'synthetic-path', () => {
      const operations = demo(process)
      const before = route(operations, process)
      const order = optimize(operations, process)
      const after = route(order, process)
      assert.deepEqual([...order].sort((a,b)=>a.id-b.id), [...operations].sort((a,b)=>a.id-b.id))
      assert.ok(Object.values(verifyRun(before, operations, process)).every(Boolean))
      assert.ok(Object.values(verifyRun(after, order, process)).every(Boolean))
      assert.ok(after.rapid <= before.rapid + tolerance)
      const metrics = ({time,rapid,kwh}) => ({cycle_s: time, travel_mm: rapid, energy_kwh: kwh})
      return {baseline: metrics(before), candidate: metrics(after)}
    })
  }
  run('2 kW × 90 s', 'analytic-physics', () => {
    checkNumber(energyKWh(2, 90), 0.05, 'kWh = kW × s / 3600')
    assert.equal(energyKWh(null, 90), null)
  })
  const report = {
    fixtureVersion: cases.version,
    evidence: 'synthetic analytical fixtures and synthetic path recipes',
    gitHead: spawnSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).stdout.trim(),
    node: process.version,
    sourceSha256: Object.fromEntries([
      'nc-fixtures.json','run.mjs','../../engine.ts','../../cncRmir.ts','../../cncPhysics.ts','../../audit.ts',
    ].map(path => [path, hash(path)])),
    supportedPrograms: cases.supported.length,
    results,
  }
  console.log(JSON.stringify(report, null, 2))
  if (results.some(result => !result.passed)) process.exitCode = 1
} finally {
  await server.close()
}
