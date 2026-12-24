import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

// Run the same standalone TS module used by Vite without writing build artifacts.
const source = await readFile(new URL('../../src/setup/setupMath.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } })
const math = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'))
const close = (actual, expected, tolerance=1e-9) => assert.ok(Number.isFinite(actual) && Math.abs(actual-expected)<=tolerance, `${actual} differs from ${expected}`)
const rotated = {translationMm:[0,0,0], quaternionXYZW:[0,0,1,1],units:'mm'}
const beam = {modulusMPa:210000,bMm:30,hMm:5,lengthMm:60,forceN:100}
const event = (startS,endS) => ({startS,endS,operators:1,blocksMachine:true,machinePowerKw:2})
const rates = {setupsPerMonth:120,laborRateRpH:75000,machineContributionRpH:200000,laborRealization:1,machineRealization:0.5}

test('A01 right-handed Z rotation, translation and renderer frame', () => {
  const pt = [10,0,0]
  math.transformPoint(rotated,pt).forEach((v,i) => close(v,[0,10,0][i],1e-6))
  math.transformPoint({...rotated,translationMm:[100,20,5]},pt).forEach((v,i) => close(v,[100,30,5][i],1e-6))
  assert.deepEqual(math.engineeringToViewer([2,3,4]),[2,4,-3])
  assert.deepEqual(math.viewerToEngineering([2,4,-3]),[2,3,4])
})
test('A02 AABB gap, penetration, tangency, threshold and diagonal separation', () => {
  const a={min:[0,0,0],max:[10,10,10]}, b={min:[12,0,0],max:[22,10,10]}
  for (const [threshold,status] of [[3,'fail'],[2,'pass'],[1,'pass']])
    assert.deepEqual(math.checkAabbClearance(a,b,threshold),{gapMm:2,status})
  assert.equal(math.checkAabbClearance(a,a,0).status,'fail')
  assert.equal(math.checkAabbClearance(a,{...b,min:[10,0,0]},0).status,'pass')
  close(math.aabbGapMm(a,{min:[13,14,0],max:[20,20,10]}),5)
})
test('A03 reject malformed transforms and mixed units', () => {
  for (const overrides of [{translationMm:[0,NaN,0]},{quaternionXYZW:[0,0,0,0]},{units:'in'}])
    assert.throws(() => math.transformPoint({...rotated,...overrides},[1,2,3]),RangeError)
})
test('A06 scaled locating rank and sensitivity to relative pivot tolerance', () => {
  const contacts = [
    [[0,0,0],[0,0,1]],[[10,0,0],[0,0,1]],[[0,10,0],[0,0,1]],
    [[0,0,0],[0,1,0]],[[10,0,0],[0,1,0]],[[0,0,0],[1,0,0]]
  ].map(([pointLocalMm,normalLocal]) => ({pointLocalMm,normalLocal}))
  assert.equal(math.locatingRank(contacts,10),6)
  contacts[5] = contacts[4]
  assert.equal(math.locatingRank(contacts,10),5)
  contacts[5] = {pointLocalMm:[0,0,0],normalLocal:[1e-10,1,0]}
  assert.equal(math.locatingRank(contacts,10),5)
  assert.equal(math.locatingRank(contacts,10,1e-12),6)
})
test('B01 ideal cantilever reference values', () => {
  const r=math.cantilever(beam)
  close(r.inertiaMm4,312.5)
  close(r.deflectionMm,0.1097142857)
  close(r.stressMPa,48)
})
test('B02 cubic length and thickness scaling', () => {
  const ref=math.cantilever(beam).deflectionMm
  close(math.cantilever({...beam,lengthMm:120}).deflectionMm,ref*8)
  close(math.cantilever({...beam,hMm:10}).deflectionMm,ref/8)
})
test('B03 scalar friction capacity only', () => {
  assert.deepEqual(math.frictionCheck(100,0.3,40),{availableN:30,status:'fail'})
  assert.deepEqual(math.frictionCheck(100,0.3,20),{availableN:30,status:'pass'})
})
test('B04 invalid elastic inputs and missing loads or rating', () => {
  for (const overrides of [{modulusMPa:0},{hMm:-1},{forceN:null}])
    assert.equal(math.cantilever({...beam,...overrides}).deflectionMm,null)
  assert.equal(math.clampRatingStatus(20,null),'unknown')
  assert.equal(math.clampRatingStatus(null,20),'unknown')
  assert.equal(math.clampRatingStatus(21,20),'fail')
})
test('B05 spherical reach proxy', () => {
  assert.equal(math.reachEnvelope(1200,1000),'outside')
  assert.equal(math.reachEnvelope(800,1000),'inside-proxy')
})
test('B06 relative orientation error, radians', () => {
  const identity=[[1,0,0],[0,1,0],[0,0,1]], z90=[[0,-1,0],[1,0,0],[0,0,1]]
  close(math.orientationErrorRad(z90,z90),0)
  close(math.orientationErrorRad(identity,z90),Math.PI/2)
  assert.equal(math.orientationErrorRad(identity,[[1,0,0],[0,1,0],[0,0,-1]]),null)
})
test('C01 monthly potential value from distinct operator and blocked time', () => {
  const before=math.summarizeEvents([event(0,900),event(900,2700)])
  const after=math.summarizeEvents([event(0,900),event(900,1500)])
  assert.equal(before.setupMakespanS,2700)
  assert.equal(after.setupMakespanS,1500)
  assert.deepEqual(math.monthlyEconomics(before,after,rates),{operatorHoursSaved:40,machineHoursSaved:40,grossPotentialRp:7000000,netMonthlyRp:null,paybackMonths:null})
  assert.equal(math.monthlyEconomics(before,after,{...rates,directSavingsRp:0,recurringCostRp:0,investmentRp:14000000}).paybackMonths,2)
  assert.equal(math.monthlyEconomics(before,after,{...rates,directSavingsRp:2000,recurringCostRp:5000}).netMonthlyRp,6997000)
  assert.equal(math.monthlyEconomics(after,before,rates).grossPotentialRp,-7000000)
})
test('C02 simultaneous blocking intervals share machine time and draw', () => {
  const r=math.summarizeEvents([event(20,80),event(20,80)])
  assert.equal(r.setupMakespanS,60)
  assert.equal(r.blockedMachineSeconds,60)
  assert.equal(r.operatorSeconds,120)
  close(r.setupEnergyKWh,2/60)
  const partial=math.summarizeEvents([event(0,60),event(30,90),{...event(90,120),blocksMachine:false}])
  assert.equal(partial.blockedMachineSeconds,90)
  assert.equal(partial.operatorSeconds,150)
})
test('C03 integrate constant machine draw once; conflicting draw is unknown', () => {
  close(math.summarizeEvents([event(0,600)]).setupEnergyKWh,1/3)
  assert.equal(math.summarizeEvents([event(0,100),{...event(50,150),machinePowerKw:3}]).setupEnergyKWh,null)
  assert.equal(math.summarizeEvents([event(0,50),event(100,150)]).setupEnergyKWh,null)
})
test('C04 accepted part denominator', () => {
  assert.equal(math.specificEnergyKWh(3,0),null)
  close(math.specificEnergyKWh(3,2),1.5)
})
test('C08 unknown observations propagate independently of known zeros', () => {
  const unknown=math.summarizeEvents(null)
  assert.ok(Object.values(unknown).every(v=>v===null))
  assert.ok(Object.values(math.monthlyEconomics(unknown,unknown,{})).every(v=>v===null))
  assert.ok(Object.values(math.cantilever({})).every(v=>v===null))
  assert.equal(math.locatingRank(null,null),null)
  assert.equal(math.frictionCheck(null,null,null).status,'unknown')
  assert.equal(math.reachEnvelope(null,null),'unknown')
  assert.equal(math.specificEnergyKWh(null,null),null)
  assert.deepEqual(math.summarizeEvents([{...event(0,60),operators:null,machinePowerKw:null}]),
    {setupMakespanS:60,blockedMachineSeconds:60,operatorSeconds:null,setupEnergyKWh:null})
  assert.ok(Object.values(math.summarizeEvents([event(10,5)])).every(v=>v===null))
  assert.ok(Object.values(math.summarizeEvents([])).every(v=>v===0))
})
