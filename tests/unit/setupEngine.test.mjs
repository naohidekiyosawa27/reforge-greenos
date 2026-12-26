import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({
  server: { middlewareMode: true, ws: false }, optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom',
})
after(() => server.close())
const e = await server.ssrLoadModule('/src/setup/setupEngine.ts')
const { route } = await server.ssrLoadModule('/src/path/engine.ts')
const { compareConsumables, weldDefaults } = await server.ssrLoadModule('/src/path/weldConsumables.ts')
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} vs ${expected}`)

test('A03/A04: input validation, blocked CNC contour and unknown holder', () => {
  const setup = e.createDemoSetup('cnc')
  const before = e.evaluateSetup(setup)
  assert.equal(before.constraints.find(c => c.id === 'access-1').status, 'fail')
  assert.equal(before.constraints.find(c => c.id === 'holder').status, 'unknown')
  for (const patch of [
    { units: 'in' }, { workpiecePose: { ...setup.workpiecePose, quaternionXYZW: [0,0,0,0] } },
    { workpiecePose: { ...setup.workpiecePose, translationMm: [null,0,0] } },
  ]) assert.throws(() => e.parseSetupJSON(JSON.stringify({ ...setup, ...patch })), /schema/)
})

test('A05/D04: bounded enumeration improves the three reference cases with repeatable output', () => {
  for (const process of ['cnc','laser','welding']) {
    const setup = e.createDemoSetup(process)
    const first = e.optimizeSetup(setup, { seed:42 })
    const second = e.optimizeSetup(setup, { seed:42 })
    assert.equal(first.evaluatedCount, first.feasibleCount + first.rejectedCount)
    assert.ok(first.feasibleCount > 0)
    if (process !== 'laser') assert.ok(first.rejectedCount > 0)
    assert.ok(first.candidate && !first.noImprovement, process)
    assert.deepEqual(first.candidate, second.candidate)
    assert.deepEqual(first.candidateSetups, second.candidateSetups)
    assert.ok(e.comparableSetups(setup, first.candidate))
    const request = e.createPathRequest(first.candidate)
    assert.equal(request.setupRevision, first.candidate.revision)
    assert.equal(request.verificationStatus, 'unverified')
    assert.equal(e.evaluateSetup(first.candidate).constraints.some(row => row.status === 'fail'), false)
    const edited = structuredClone(first.candidate)
    edited.operations[0].points[1][0] += 1
    assert.equal(e.comparableSetups(setup, edited), false)
  }
})

test('C05: same six accepted rectangles, same utilization and larger computed rectangular remnant', () => {
  const setup = e.createDemoSetup('laser')
  const before = e.evaluateSetup(setup)
  const { candidate } = e.optimizeSetup(setup)
  const after = e.evaluateSetup(candidate)
  near(before.metrics.utilizationPct,16.77)
  near(after.metrics.utilizationPct,16.77)
  assert.ok(after.remnant.areaMm2 > before.remnant.areaMm2)
  near(after.remnant.areaMm2, after.remnant.width * after.remnant.height)
  assert.equal(after.metrics.actualReuseKg, null)
})

test('C06: fixed welding seams, arc time and controlled gas-window assumption preserve usage', () => {
  const setup = e.createDemoSetup('welding')
  const { candidate } = e.optimizeSetup(setup)
  const a = e.createPathRequest(setup)
  const b = e.createPathRequest(candidate)
  const ra = route(a.operations,'Welding',a.motionOrigin)
  const rb = route(b.operations,'Welding',b.motionOrigin)
  const result = compareConsumables(ra.moves,rb.moves,{...weldDefaults,preFlow:0,postFlow:0,extraPurge:0},1)
  near(ra.time - ra.air, rb.time - rb.air)
  for (const row of result.rows) near(row.original,row.candidate)
})

test('C07: impossible travel and unchanged feasible incumbent', () => {
  const setup = e.createDemoSetup('cnc')
  const impossible = e.optimizeSetup({...setup,bedDimensionsMm:[5,5,5]})
  assert.equal(impossible.feasibleCount,0)
  assert.equal(impossible.candidate,null)
  // A compact layout in an otherwise identical blank has no remnant gain.
  const fixed = e.optimizeSetup(e.createDemoSetup('laser')).candidate
  const result = e.optimizeSetup(fixed)
  assert.equal(result.noImprovement,true)
  assert.deepEqual(result.candidate,fixed)
})
