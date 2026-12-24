import test, {after} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'

const server = await createServer({server:{middlewareMode:true,ws:false}, optimizeDeps:{noDiscovery:true,include:[]}, appType:'custom'})
after(() => server.close())
const s = await server.ssrLoadModule('/schedule.ts')
const library = await server.ssrLoadModule('/setupLibrary.ts')
const {createDemoSetup} = await server.ssrLoadModule('/setupEngine.ts')

const slot = (patch = {}) => ({
  id:'mill', job:'JOB-21', part:'Frame bracket', operation:'Finish face', process:'cnc', machine:'CNC  01',
  date:'2026-12-21', start:'08:00', end:'09:00', status:'planned', setupKey:'', afterId:'', demo:false, ...patch,
})

function memoryStorage() {
  const data = new Map()
  return {getItem:key => data.get(key) ?? null, setItem:(key,value) => data.set(key,value)}
}

test('machine overlaps are case/space insensitive and adjacent bookings are allowed', () => {
  const original = slot()
  const next = slot({id:'next', machine:' cnc 01 ', start:'08:30', end:'09:30'})
  assert.equal(s.validateSlot(next,[original]).code,'overlap')
  assert.equal(s.validateSlot({...next,start:'09:00'},[original]),undefined)
  assert.equal(s.validateSlot({...next,machine:'CNC 02'},[original]),undefined)
  assert.equal(s.validateSlot({...next,date:'2026-12-22'},[original]),undefined)
  assert.equal(s.validateSlot({...next,end:'08:30'},[]).code,'time')
})

test('a welding handoff checks planned times, job identity, and predecessor completion', () => {
  const mill = slot()
  const weld = slot({id:'weld', job:'job-21', afterId:mill.id, machine:'WELD-01', process:'welding', start:'09:00', end:'10:00'})
  assert.equal(s.validateSlot(weld,[mill]),undefined)
  assert.equal(s.validateSlot({...weld,start:'08:59'},[mill]).code,'sequence')
  assert.equal(s.validateSlot({...weld,job:'JOB-22'},[mill]).code,'predecessor')
  assert.equal(s.validateSlot({...weld,status:'in-progress'},[mill]).code,'pending')
  assert.equal(s.validateSlot({...mill,end:'09:01'},[mill,weld]).code,'sequence')
  assert.equal(s.validateSlot({...weld,status:'in-progress'},[{...mill,status:'complete'}]),undefined)
  assert.equal(s.validateSlot(mill,[mill,{...weld,status:'in-progress'}]).code,'pending')
})

test('calendar weeks and stored dates stay stable across month and year boundaries', () => {
  assert.equal(s.weekStart('2027-01-01'),'2026-12-28')
  assert.equal(s.addCalendarDays('2028-02-28',1),'2028-02-29')
  assert.equal(s.validCalendarDay('2026-02-29'),false)
  const storage = memoryStorage()
  s.storeSchedule(storage,[slot()])
  assert.deepEqual(s.readSchedule(storage),[slot()])
  storage.setItem(s.scheduleStorageKey,'[{"id":"broken"}]')
  assert.throws(() => s.readSchedule(storage),/Invalid schedule/)
})

test('legacy setup migration and later saves retain a previously scheduled revision', () => {
  const storage = memoryStorage()
  const baseline = createDemoSetup('cnc')
  const candidate = {...baseline, revision:2}
  storage.setItem(library.setupStorageKey,JSON.stringify({baseline,candidate}))
  assert.equal(library.readSetupLibrary(storage)[0].key,'legacy')
  assert.equal(library.saveSetupSnapshot(storage,{baseline,candidate}),'legacy')
  const later = {...candidate, revision:3, clearanceMm:5}
  const latestKey = library.saveSetupSnapshot(storage,{baseline,candidate:later})
  assert.equal(library.saveSetupSnapshot(storage,{baseline,candidate:later}),latestKey)
  const saved = library.readSetupLibrary(storage)
  assert.deepEqual(saved.map(r => [r.key,r.candidate.revision]),[[latestKey,3],['legacy',2]])
  assert.equal(library.readSetupPair(storage.getItem(library.setupStorageKey)).candidate.revision,3)
  assert.equal(library.readSetupPair(JSON.stringify(saved[1])).candidate.clearanceMm,baseline.clearanceMm)
})
