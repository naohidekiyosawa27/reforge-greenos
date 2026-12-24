import assert from 'node:assert/strict'
import test, {after} from 'node:test'
import {createServer} from 'vite'

const server = await createServer({server:{middlewareMode:true,ws:false},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'})
after(() => server.close())
const {inspectCncCrashes} = await server.ssrLoadModule('/src/cnc/crashDetection.ts')
const {cursor, simulateCnc, jobs} = await server.ssrLoadModule('/src/cnc/cncEngine.ts')
const {machineProfiles} = await server.ssrLoadModule('/src/cnc/cncCatalog.ts')
const {fixtureBoxesAtStock} = await server.ssrLoadModule('/src/cnc/cncSetup.ts')

const move = (changes = {}) => ({
  segment_id: 21, operation_id: 'APPROACH', tool_id: 'T06', motion_type: 'rapid',
  orientation: [0, 0, 1], start_position: [0, 1, 0], end_position: [100, 1, 0],
  startS: 12, endS: 22, estimated_duration_s: 10, length_mm: 100,
  acceleration_mm_s2: null, feed_rate_mm_min: 600, changes: [], ...changes,
})
const inspect = (segment, ...fixtures) => inspectCncCrashes({segments: [segment], fixtures})
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} ≠ ${expected}`)

test('a thin fixture between both motion endpoints yields a tool contact interval on the program clock', () => {
  const {contacts, checkedSegments} = inspect(move(), {min: [49.99, 0, 0], max: [50.01, 2, 2]})
  assert.equal(checkedSegments, 1)
  assert.equal(contacts.length, 1)
  const contact = contacts[0]
  assert.equal(contact.part, 'tool')
  assert.equal(contact.segmentId, 21)
  assert.equal(contact.operationId, 'APPROACH')
  near(contact.startS, 16.599)
  near(contact.endS, 17.401)
  near(contact.pointMm[0], 45.99)
})

test('a diagonal clearance inside the square radial bounds misses the round tool proxy', () => {
  const segment = move({start_position: [-3, -3, 0], end_position: [-3, -3, 0], length_mm: 0, motion_type: 'dwell'})
  assert.deepEqual(inspect(segment, {min: [0, 0, 0], max: [2, 2, 2]}).contacts, [])
})

test('tangency at a rounded XY corner and a closed axial boundary counts as contact', () => {
  const k = -Math.sqrt(8)
  const segment = move({start_position: [k-1, k+1, 1], end_position: [k+1, k-1, 1], length_mm: Math.sqrt(8)})
  const {contacts} = inspect(segment, {min: [0, 0, 0], max: [2, 2, 1]})
  assert.equal(contacts.length, 1)
  near(contacts[0].startS, 17)
  near(contacts[0].endS, 17)
})

test('a fixture above the tool and beyond its radius can hit the holder alone', () => {
  const {contacts} = inspect(move(), {min: [50, 8, 28], max: [51, 9, 29]})
  assert.deepEqual(contacts.map(contact => contact.part), ['holder'])
  near(contacts[0].pointMm[0], 50 - Math.sqrt(100 - 49))
})

test('the seek point follows accelerated playback and retains the approach endpoint', () => {
  const segment = move({start_position: [0, 1, 30], end_position: [0, 1, 20], length_mm: 10,
    startS: 12, endS: 14, estimated_duration_s: 2, acceleration_mm_s2: 10, feed_rate_mm_min: 1200})
  const {contacts} = inspect(segment, {min: [-1, 0, 19], max: [1, 2, 20]})
  assert.equal(contacts.length, 1)
  near(contacts[0].startS, 14)
  near(contacts[0].pointMm[2], 20)
  assert.ok(contacts[0].reviewS < segment.endS)
  near(cursor([segment], contacts[0].reviewS).point[2], 20)

  const earlier = inspect(segment, {min: [-1, 0, 19], max: [1, 2, 29]}).contacts[0]
  near(earlier.startS, 12 + Math.sqrt(.2))
  near(cursor([segment], earlier.reviewS).point[2], 29)
})

test('tool changes use the returning and incoming tool only during their mounted windows', () => {
  const change = {motion_type: 'tool change', start_position: [0, 1, 0], end_position: [0, 1, 0], length_mm: 0,
    startS: 0, endS: 4, estimated_duration_s: 4, feed_rate_mm_min: null}
  const fixture = {min: [6, 0, 0], max: [7, 2, 2]}
  const program = {fixtures: [fixture], segments: [
    move({...change, segment_id: 1, phase: 'Return previous tool', tool_id: 'T01', nextTool: 'T02'}),
    move({...change, segment_id: 2, phase: 'Index magazine', tool_id: null, nextTool: 'T02', startS: 4, endS: 8}),
    move({...change, segment_id: 3, phase: 'Install tool', tool_id: null, nextTool: 'T02', startS: 8, endS: 12}),
  ]}
  const {contacts, checkedSegments, uncheckedSegments} = inspectCncCrashes(program)
  assert.equal(checkedSegments, 2)
  assert.deepEqual(uncheckedSegments, [])
  assert.deepEqual(contacts.map(c => [c.segmentId, c.toolId, c.part]), [[1, 'T01', 'tool'], [3, 'T02', 'tool']])
  near(contacts[0].endS, 3)
  near(contacts[1].startS, 9.8)
  assert.equal(cursor(program.segments, contacts[1].reviewS).mountedTool, 'T02')
})

test('missing fixtures and unsupported inputs remain distinct from a checked move without contacts', () => {
  assert.equal(inspect(move()).checkedSegments, 0)
  const program = {fixtures: [{min: [50, 0, 0], max: [49, 2, 2]}, {min: [50, 20, 0], max: [51, 21, 2]}], segments: [
    move(), move({segment_id: 22, orientation: [0, 1, 0]}), move({segment_id: 23, tool_id: 'missing'}),
    move({segment_id: 24, motion_type: 'unsupported'}), move({segment_id: 25, tool_id: null}),
  ]}
  const report = inspectCncCrashes(program)
  assert.equal(report.checkedSegments, 1)
  assert.deepEqual(report.invalidFixtureNumbers, [1])
  assert.deepEqual(report.contacts, [])
  assert.deepEqual(report.uncheckedSegments.map(s => [s.segmentId, s.reason]),
    [[22, 'orientation'], [23, 'tool'], [24, 'motion'], [25, 'tool']])
})

test('the simulated program uses transformed stock-frame fixtures and keeps its verified deltas', () => {
  const fixtures = fixtureBoxesAtStock({transform: {translationMm: [120, 200, 20], quaternionXYZW: [0, 0, 0, 1]},
    keepOutVolumes: [{min: [120, 175, 80], max: [121, 177, 81]}]})
  assert.deepEqual(fixtures, [{min: [0, -25, 60], max: [1, -23, 61]}])
  const {optimized} = simulateCnc({machine: machineProfiles[0], job: jobs[0], strategy: 'Zig-zag', endMill: 'T06',
    cuttingSpeed: 130, chipLoad: .045, specificForce: 700, efficiency: .8, stepping: .5,
    setup: {id: 'translated', revision: 1, setupEnergyKWh: null, fixtures}})
  const before = structuredClone(optimized)
  const {contacts} = inspectCncCrashes(optimized)
  assert.ok(contacts.some(c => c.phase === 'Install tool' && c.toolId === 'T01' && c.part === 'tool'))
  assert.ok(contacts.some(c => c.motion === 'rapid' && c.part === 'tool'))
  assert.deepEqual(optimized, before)
})
