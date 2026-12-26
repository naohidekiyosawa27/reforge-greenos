import assert from 'node:assert/strict'
import test,{after} from 'node:test'
import {createServer} from 'vite'

const server=await createServer({server:{middlewareMode:true,ws:false},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'})
after(()=>server.close())
const cnc=await server.ssrLoadModule('/src/cnc/cncEngine.ts')
const data=await server.ssrLoadModule('/src/cnc/cncCatalog.ts')
const near=(a,b,e=1e-8)=>assert.ok(Math.abs(a-b)<e,`${a} ≠ ${b}`)
const settings={job:cnc.jobs[0],machine:data.machineProfiles[0],strategy:'Zig-zag',endMill:'T06',cuttingSpeed:130,
  chipLoad:.045,specificForce:700,efficiency:.8,stepping:.5}

test('Machine, strategy and tooling catalogs have the required stable records',()=>{
  for(const [collection,count,key] of [[data.operations,47,'id'],[data.tools,30,'id']]){
    assert.equal(collection.length,count)
    assert.equal(new Set(collection.map(row=>row[key])).size,count)
  }
  assert.equal(data.strategies.length,20)
  assert.equal(data.machineTypes.length,7)
  assert.equal(data.operations.filter(o=>o.implemented).length,11)
  assert.equal(data.machineProfiles[1].axis_acceleration_mm_s2,null)
  assert.equal(data.machineProfiles[2].spindle_speed_min_max_rpm[1],4000)
})
test('Triangular, trapezoidal and constant-speed motion agree with references',()=>{
  near(cnc.moveSeconds(25,6000,100),1)
  near(cnc.moveSeconds(300,6000,100),4)
  near(cnc.moveSeconds(300,6000,null),3)
})
test('Milling equations and spindle cap use explicit units',()=>{
  const p=cnc.millingPhysics(Math.PI*100,10,.1,4,2,3,600,6000)
  near(p.rpm,6000);near(p.feed,2400);near(p.nominalRemovalMm3Min,14400)
  near(p.nominalCuttingPowerKw,.144);near(p.nominalTorqueNm,.2292)
})
test('ATC conserves total duration and the planner preserves precedence and final stock',()=>{
  const {baseline,optimized,evaluated}=cnc.simulateCnc(settings)
  assert.equal(evaluated,6)
  assert.equal(baseline.cycles,5)
  assert.equal(optimized.cycles,3)
  near(baseline.changeSeconds,25)
  near(optimized.changeSeconds,15)
  for(const f of optimized.order)for(const id of f.after)
    assert.ok(optimized.order.findIndex(opt=>opt.id===id)<optimized.order.indexOf(f))
  assert.deepEqual(baseline.finalHeights,optimized.finalHeights)
  assert.ok(optimized.segments.some(s=>s.phase==='Return previous tool' && s.tool_id==='T01'))
  assert.ok(optimized.segments.some(s=>s.phase==='Install tool' && s.nextTool==='T12'))
})
test('Progressive stock has no negative heights or duplicated chip volume',()=>{
  const {optimized:p}=cnc.simulateCnc(settings)
  assert.deepEqual(cnc.stockAt(p.segments,0),cnc.blankStock())
  const last=cnc.stockAt(p.segments,p.time)
  assert.deepEqual(last,p.finalHeights)
  assert.ok(last.every(n=>n>=0&&n<=cnc.stock.height))
  near(p.removedMm3,last.reduce((s,z)=>s+(cnc.stock.height-z)*cnc.stock.cell**2,0))
  assert.ok(p.removedMm3>0)
  const segment=p.segments.find(s=>s.removed_volume_mm3>0&&s.motion_type==='cutting')
  const idle=settings.machine.machine_idle_power_kw+settings.machine.auxiliary_power_kw
  near(segment.estimated_energy_kwh,idle*segment.estimated_duration_s/3600+
    settings.specificForce*segment.removed_volume_mm3/(3.6e9*settings.efficiency),1e-12)
})
test('All implemented strategies generate different trajectories and equal-order stock pairs',()=>{
  const paths=[]
  for(const strategy of [...data.supportedStrategies].filter(s=>s!=='Helical')){
    const {baseline,optimized}=cnc.simulateCnc({...settings,strategy})
    assert.deepEqual(baseline.finalHeights,optimized.finalHeights)
    paths.push(optimized.segments.filter(s=>s.operation_id==='POCKET-A').map(s=>s.end_position))
  }
  assert.notDeepEqual(paths[0],paths[1])
  assert.notDeepEqual(paths[1],paths[2])
})
test('Missing power propagates unknown, reference-only machines and strategies reject execution',()=>{
  assert.equal(cnc.simulateCnc({...settings,machine:data.machineProfiles[1]}).optimized.energyKWh,null)
  assert.throws(()=>cnc.simulateCnc({...settings,machine:data.machineProfiles[2]}),/reference-only/)
  assert.throws(()=>cnc.simulateCnc({...settings,strategy:'Adaptive clearing'}),/catalogue/)
  assert.throws(()=>cnc.simulateCnc({...settings,machine:data.customProfile(data.machineTypes[0])}),/rapid speed/)
  const tight={...settings,machine:{...settings.machine,axis_travel_mm:[20,20,20]}}
  assert.ok(cnc.simulateCnc(tight).optimized.flaggedSegments>0)
})
