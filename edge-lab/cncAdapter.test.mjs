import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {test} from 'node:test'
import {createCncAdapter,summarizeCncObservations} from './cncAdapter.mjs'
import {createCncSimulator} from './cncSimulator.mjs'

test('adapter preserves the last valid cursor when the controller response is incomplete',async t=>{
  let elapsed=0
  const simulator=createCncSimulator({now:()=>elapsed,wall:()=>Date.UTC(2027,0,15)})
  const server=createServer(simulator.handle)
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}))
  const adapter=createCncAdapter('http://127.0.0.1:'+server.address().port)
  simulator.start()
  elapsed=500
  await adapter.poll()
  const original=adapter.snapshot()
  assert.equal(original.connection.state,'connected')
  assert.equal(original.observations.length,2)

  // A controller reboot resets its source cursor and creates a new session.
  simulator.start()
  await adapter.poll()
  const interrupted=adapter.snapshot()
  assert.equal(interrupted.connection.state,'reconnecting')
  assert.match(interrupted.connection.error,/session changed/)
  assert.deepEqual(interrupted.observations,original.observations)
  assert.equal(interrupted.job.runId,original.job.runId)
})

test('energy excludes invalid sample boundaries and the adapter confines reads to the simulator host',()=>{
  const samples=[
    {elapsedS:0,powerKw:2,quality:'ok'},
    {elapsedS:.5,powerKw:null,quality:'invalid'},
    {elapsedS:1,powerKw:4,quality:'ok'},
    {elapsedS:1.5,powerKw:0,quality:'ok',execution:'complete'},
  ]
  const summary=summarizeCncObservations(samples,.5)
  assert.equal(summary.coveredS,.5)
  assert.equal(summary.coverage,1/3)
  assert.ok(Math.abs(summary.energyKWh-2/3600)<1e-12)
  assert.throws(()=>createCncAdapter('http://example.test:9000'),/local controller simulator/)
})
