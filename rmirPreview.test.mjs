import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import test, {after} from 'node:test'
import {createServer} from 'vite'

const server = await createServer({
  server: {middlewareMode:true, ws:false},
  optimizeDeps: {noDiscovery:true, include:[]},
  appType: 'custom',
})
after(() => server.close())
const {createNcPreview} = await server.ssrLoadModule('/rmirPreview.ts')

test('common subset exports identical canonical records with traceable source and no machine assignment', async () => {
  const source = 'G21\r\nG90\r\nG0 X2\r\nG1 Z-3 F120'
  const basic = await createNcPreview(source, 'basic')
  const extended = await createNcPreview(source, 'extended')
  assert.deepEqual(basic.records, extended.records)
  assert.equal(basic.schema_version, 1)
  assert.equal(basic.source.text, source)
  assert.equal(basic.source.sha256, createHash('sha256').update(source).digest('hex'))
  assert.equal(basic.records[0].state, 'RAPID')
  assert.equal(basic.records[1].state, 'UNKNOWN')
  assert.equal(basic.records[1].feed_mm_min, 120)
  assert.equal(basic.machine_profile_id, null)
  assert.equal(basic.verification_status, 'unverified')
})

test('extended export preserves tool state and signed arc geometry', async () => {
  const preview = await createNcPreview('G21 G90 G17\nT3 M6 S1200\nG0 X10\nG2 X0 Y-10 I-10 F100', 'extended')
  assert.equal(preview.records[0].state, 'TOOL_CHANGE')
  const arc = preview.records[2]
  assert.deepEqual(arc.to_mm, [0, -10, 0])
  assert.equal(arc.tool_number, 3)
  assert.equal(arc.spindle_setpoint_rpm, 1200)
  assert.equal(arc.arc.sweep_rad, -Math.PI / 2)
  assert.ok(Math.abs(arc.arc.length_mm - 5 * Math.PI) < 1e-8)
})

test('unsupported source fails before export', async () => {
  await assert.rejects(createNcPreview('G21\nG90\nG81 X5 Y5 Z-10', 'basic'), /G81/)
  await assert.rejects(createNcPreview('G21 G90 G54\nG0 X5', 'extended'), /G54/)
})
