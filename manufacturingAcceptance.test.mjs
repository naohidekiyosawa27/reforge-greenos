import assert from 'node:assert/strict'
import {after,test} from 'node:test'
import {readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {createServer} from 'vite'

const server=await createServer({server:{middlewareMode:true,ws:false},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'})
after(()=>server.close())
const load=(file)=>server.ssrLoadModule('/'+file+'.ts')
const [manufacturing,cnc,physics,setup,design,rmir,consumables]=await Promise.all(
  ['manufacturingEngine','cncEngine','cncPhysics','setupMath','designEngine','cncRmir','weldConsumables'].map(load))
const data=JSON.parse(await readFile(new URL('./design-fixtures/expected.json',import.meta.url),'utf8')).fixtures
const close=(actual,expected,epsilon=1e-8)=>assert.ok(Math.abs(actual-expected)<=epsilon,actual+' differs from '+expected)
const inputs={scenario:'clearance',friction:.25,acceptedParts:null}

function packet(id='DI-01'){
  const fixture=data.find(row=>row.id===id)
  const snapshot={id:id+'@7',projectId:id,version:7,sourceKind:'synthetic',process:'cnc',stock:fixture.bounds,reviewer:'Benchmark reviewer',
    approvedAt:'2026-12-04T00:00:00Z',sources:['pdf','step'].map(type=>({id:type,type,partNumber:id,sha256:fixture.hashes[id+'.'+type],revision:'C',originalUnits:'mm'})),
    requirements:fixture.requirements.map(r=>({...r,critical:true,reviewState:'approved',linkReview:'confirmed',modifier:null,source:{sourceId:'pdf'}})),
    features:fixture.features.map(f=>({...f,instanceId:'M1',faceIds:['M1-F1']}))}
  return {snapshot,stock:fixture.bounds,plan:design.buildPlan(snapshot,snapshot.version,{...design.cappReplayInputs})}
}
const run=()=>manufacturing.runManufacturingJob(packet(),inputs)

test('T01 · real STEP input of one inch normalizes to 25.4 mm through OCCT',async()=>{
  const original=await readFile(new URL('./node_modules/occt-import-js/test/testfiles/cube-units/cube-in.step',import.meta.url),'utf8')
  assert.match(original,/CONVERSION_BASED_UNIT\('INCH'/)
  const known=original.replaceAll('39.370078740157','1.')
  const occt=await createRequire(import.meta.url)('occt-import-js')()
  const result=occt.ReadStepFile(Buffer.from(known),{linearUnit:'millimeter'})
  assert.ok(result.success)
  const all=result.meshes.flatMap(m=>m.attributes.position.array)
  for(let i=0;i<3;i++){
    const axis=all.filter((_,j)=>j%3===i)
    close(Math.max(...axis)-Math.min(...axis),25.4,1e-5)
  }
})
test('T02 · D25 versus D20 is held for conflict review',()=>{
  const r={...design.draftRequirement('R',{sourceId:'pdf'}),kind:'diameter',description:'D25',unit:'mm',nominal:25,minus:0,plus:.021,
    reviewState:'approved',linkReview:'confirmed',featureIds:['DIAM'],standardEdition:'Y14.5-2018'}
  const project={...design.newProject(),drawing:{id:'pdf'},features:[{id:'DIAM',instanceId:'M1',type:'through-hole',sizeMm:20}]}
  assert.ok(design.requirementIssues(project,r).some(s=>s.includes('25 differs from CAD 20')))
})
test('T03 · beam never reams before drilling; infeasible DAG rejects',()=>{
  const nodes=[{id:'drill',after:[],toolId:'T12'},{id:'ream',after:['drill'],toolId:'T14'},{id:'spot',after:[],toolId:'T16'}]
  assert.ok(manufacturing.beamOrders(nodes).every(p=>p.findIndex(x=>x.id==='drill')<p.findIndex(x=>x.id==='ream')))
  assert.throws(()=>manufacturing.beamOrders([nodes[1],nodes[0]]),/INFEASIBLE_DAG/)
})
test('T04 · ten-millimeter stock retains 800 mm³ after 2 mm removal',()=>{
  const grid={width:10,depth:10,height:10,cell:1},heights=cnc.blankStock(grid)
  const removed=cnc.removeStock(heights,[5,5,8],[5,5,8],10,grid)
  close(removed.volume,200)
  close(heights.reduce((x,y)=>x+y,0),800)
  assert.ok(heights.every(z=>z>=0))
})
test('T05 · stop-to-stop motion benchmark within 1 ms',()=>{
  close(10*cnc.moveSeconds(10,6000,500),2.8284,.001)
  close(cnc.moveSeconds(120,6000,500),1.4,.001)
})
test('T06 · removal rate, cutting power and constant draw',()=>{
  const model=cnc.millingPhysics(Math.PI*10*3,10,.1,2,2,5,1500)
  close(model.nominalRemovalMm3Min,6000);close(model.nominalCuttingPowerKw,.15)
  close(physics.energyKWh(2,90),.05)
})
test('T07 · linear-elastic fixture deflection scales cubically',()=>{
  const args={bMm:30,hMm:5,forceN:100,modulusMPa:210000}
  const long=setup.cantilever({...args,lengthMm:60}),short=setup.cantilever({...args,lengthMm:30})
  close(long.deflectionMm,.1097,.0001);close(long.deflectionMm/short.deflectionMm,8)
})
test('T08 · 0.025833 Nm³ with gas on; zero during gas-off travel',()=>{
  close(manufacturing.laserGas(30,6.2*.5,true),.025833,.000001)
  assert.equal(manufacturing.laserGas(30,6.2,false),0)
  const panel=manufacturing.laserPanel()
  assert.ok(panel.events.filter(e=>e.kind==='rapid').every(e=>e.gasState==='off'))
  assert.ok(panel.events.findIndex(e=>e.operationId==='OUTER')>panel.events.findLastIndex(e=>e.operationId==='INNER'))
  assert.ok(panel.gas>0)
  const unknown=panel.events.map(e=>e.gasState==='on'?{...e,gasFlowNm3H:null}:e)
  assert.equal(manufacturing.sumJobEvents(unknown).gasNm3,null)
  assert.equal(manufacturing.sumJobEvents(panel.events.filter(e=>e.gasState==='off')).gasNm3,0)
})
test('T09 · weld reference heat and gas',()=>{
  close(manufacturing.weldHeat(20,100,.8,5),320);close(manufacturing.weldGasLiters(12,30),6)
})
test('T10 · equal weld length, arc duration and starts give equal filler and tungsten',()=>{
  const a=[{t0:0,t1:5,work:true,mm:40},{t0:5,t1:10,work:false,mm:20},{t0:10,t1:20,work:true,mm:60}]
  const b=[{t0:0,t1:10,work:true,mm:60},{t0:10,t1:19,work:false,mm:25},{t0:19,t1:24,work:true,mm:40}]
  const outcome=consumables.compareConsumables(a,b,consumables.weldDefaults,1)
  assert.equal(outcome.original.arcStarts,outcome.candidate.arcStarts)
  assert.equal(outcome.original.fillerGrams,outcome.candidate.fillerGrams)
  assert.equal(outcome.original.tungstenElectrodeEquivalent,outcome.candidate.tungstenElectrodeEquivalent)
})
test('T11 · zero or missing accepted output gives unavailable SEC; unsupported NC rejects',()=>{
  assert.equal(setup.specificEnergyKWh(.15,0),null);assert.equal(setup.specificEnergyKWh(.15,null),null)
  assert.throws(()=>rmir.parseCncRmir('G21 G90\nG81 X20 Y20 Z-1 F100'),/Unsupported/)
})
test('T12 · unknown fixture friction and stale approval; fixture interference rejects',()=>{
  const unknown=manufacturing.runManufacturingJob(packet(),{...inputs,friction:null})
  assert.equal(unknown.job.checks.find(g=>g.id==='FRICTION').status,'unknown')
  assert.equal(unknown.job.productionExport,false)
  assert.equal(unknown.job.checks.find(g=>g.id==='CONTROLLER').status,'unknown')
  const old=packet()
  assert.ok(manufacturing.runManufacturingJob({...old,plan:{...old.plan,snapshotId:'older'}},inputs).reasons.includes('STALE_APPROVAL'))
  const obstructed=manufacturing.runManufacturingJob(packet(),{...inputs,scenario:'interference'})
  assert.ok(obstructed.job.rejectedAlternatives.length>0)
  assert.equal(obstructed.job.checks.find(g=>g.id==='MOTION_ENVELOPE').status,'fail')
})
test('T13 · paired plate and pocket keep approved constraints and equivalent final stock, with event-derived KPIs',()=>{
  for(const id of ['DI-01','DI-12']){
    const original=packet(id),out=manufacturing.runManufacturingJob(original,inputs)
    assert.ok(out.result,JSON.stringify(out.reasons))
    assert.equal(out.job.checks.find(g=>g.id==='MOTION_ENVELOPE').status,'pass',
      id+' '+JSON.stringify(out.result.optimized.segments.filter(s=>s.collision_check_status!=='unverified').slice(0,3)
        .map(s=>[s.segment_id,s.motion_type,s.collision_check_status,s.start_position,s.end_position])))
    assert.deepEqual(out.job.requirements,original.snapshot.requirements)
    assert.deepEqual(out.result.baseline.finalHeights,out.result.optimized.finalHeights)
    assert.equal(out.job.checks.find(g=>g.id==='CAPP_HANDOFF').status,'pass')
    assert.deepEqual(out.job.reviewPlan.operations,original.plan.operations)
    for(const job of [out.job.baseline,out.job.candidate]){
      const last=new Set()
      assert.deepEqual(job.operations.map(op=>op.planOperationId).sort(),original.plan.operations.map(op=>op.id).sort())
      for(const op of job.operations){
        const approved=original.plan.operations.find(p=>p.id===op.planOperationId)
        assert.deepEqual([op.featureIds,op.toolId,op.requirementIds],[[approved.featureId],approved.toolId,approved.requirementIds])
        assert.ok(approved.requires.every(parent=>last.has(parent)))
        last.add(op.planOperationId)
      }
    }
    assert.equal(out.job.checks.find(g=>g.id==='EVENT_RECONCILIATION').status,'pass')
    assert.equal(out.job.checks.find(g=>g.id==='QUALITY').status,'unknown')
    assert.ok(out.job.candidate.summary.removed>0)
    const expected=out.job.candidate.events.reduce((n,e)=>n+e.powerKw*(e.t1_s-e.t0_s)/3600,0)
    close(out.job.metrics[1].energy.value,expected)
    assert.equal(out.job.metrics[1].specific.value,null)
  }
  const changed=packet();changed.snapshot.requirements[0].nominal=8.1
  assert.ok(manufacturing.runManufacturingJob(changed,inputs).reasons.includes('REQUIREMENT_SET_CHANGED'))
  assert.ok(manufacturing.runManufacturingJob(packet('DI-22'),inputs).reasons.includes('UNSUPPORTED_GEOMETRY'))
})
test('CAPP handoff rejects a blocked plan, impossible dependencies and recipe identity changes',()=>{
  const incompatible=packet('DI-12')
  incompatible.plan=design.buildPlan(incompatible.snapshot,incompatible.snapshot.version,
    {...incompatible.plan.inputs,capabilityMm:.08})
  assert.equal(incompatible.plan.state,'blocked')
  const blocked=manufacturing.runManufacturingJob(incompatible,inputs)
  assert.equal(blocked.result,null)
  assert.ok(blocked.reasons.some(reason=>reason.includes('Requirement tighter than entered capability')))
  const tamperedState=manufacturing.runManufacturingJob({...incompatible,plan:{...incompatible.plan,state:'review-only'}},inputs)
  assert.ok(tamperedState.reasons.includes('CAPP_PLAN_BLOCKED'))

  const cycle=packet()
  cycle.plan.operations[0].requires.push(cycle.plan.operations[1].id)
  assert.ok(manufacturing.runManufacturingJob(cycle,inputs).reasons.includes('CAPP_INVALID_DEPENDENCIES'))
  const missingEdge=packet()
  missingEdge.plan.operations[1].requires=[]
  assert.ok(manufacturing.runManufacturingJob(missingEdge,inputs).reasons.includes('CAPP_PLAN_MISMATCH'))
  const wrongTool=packet()
  wrongTool.plan.operations[1].toolId='T06'
  assert.ok(manufacturing.runManufacturingJob(wrongTool,inputs).reasons.includes('CAPP_PLAN_MISMATCH'))
  const wrongMachine=packet()
  wrongMachine.plan.inputs.machineProfile='Unverified profile'
  assert.ok(manufacturing.runManufacturingJob(wrongMachine,inputs).reasons.includes('CAPP_PROFILE_MISMATCH'))
  const duplicateHash=packet()
  duplicateHash.snapshot.sources[1].sha256=duplicateHash.snapshot.sources[0].sha256
  assert.ok(manufacturing.runManufacturingJob(duplicateHash,inputs).reasons.includes('SOURCE_REVISION_OR_HASH_MISMATCH'))
})
test('T14 · model manifests disclose untrained status and synthetic scenario evidence',async()=>{
  const manifest=JSON.parse(await readFile(new URL('./manufacturing-datasets.json',import.meta.url),'utf8'))
  assert.equal(manifest.model.trainingRun,null)
  assert.equal(manifest.model.metrics,null)
  const {job}=run()
  assert.equal(job.metrics[1].energy.origin,'estimated')
  assert.equal(job.metrics[1].energy.uncertainty,null)
  assert.ok(manufacturing.manufacturingMemory.every(c=>c.measuredEnergyKWh===null&&c.executable===false))
})

test('Integrated DI-01 verifies setup lineage, the motion frame, and independent setup plus replay totals',()=>{
  const approved=packet()
  const bound=manufacturing.createManufacturingSetup(approved)
  assert.ok(bound)
  const result=manufacturing.runManufacturingJob(approved,inputs,bound)
  assert.ok(result.job,JSON.stringify(result.reasons))
  const {job}=result
  assert.deepEqual(job.checks.filter(g=>g.status==='fail'),[],
    JSON.stringify(result.result.optimized.segments.filter(s=>s.collision_check_status!=='unverified').slice(0,5)
      .map(s=>[s.collision_check_status,s.motion_type,s.start_position,s.end_position])))
  assert.equal(job.linkedSetup.setup.jobId,job.audit.approvedDesign)
  assert.equal(job.checks.find(g=>g.id==='WORKHOLDING').status,'unknown')
  assert.equal(job.productionExport,false)
  const setupTime=job.linkedSetup.setupEvents.reduce((sum,e)=>sum+e.endS-e.startS,0)
  const setupEnergy=job.linkedSetup.setupEvents.reduce((sum,e)=>sum+e.machinePowerKw*(e.endS-e.startS)/3600,0)
  for(const run of [job.baseline,job.candidate]){
    assert.ok(run.operations.every(op=>op.setupId===bound.id&&op.setupRevision===bound.revision))
    const totals=job.totals.find(row=>row.id===run.id)
    close(totals.durationS,setupTime+run.events.at(-1).t1_s)
    close(totals.energyKWh,setupEnergy+run.events.reduce((sum,e)=>sum+e.powerKw*(e.t1_s-e.t0_s)/3600,0))
    close(totals.removedMm3,run.events.reduce((sum,e)=>sum+e.removedMm3,0))
  }
  const revised={...bound,revision:2,eventSeconds:{...bound.eventSeconds,loading:bound.eventSeconds.loading+30}}
  const updated=manufacturing.runManufacturingJob(approved,inputs,revised).job
  close(updated.totals[1].durationS-job.totals[1].durationS,30)
  close(updated.totals[1].energyKWh-job.totals[1].energyKWh,30*bound.setupPowerKw/3600)
  assert.equal(updated.candidate.operations[0].setupRevision,2)
  assert.deepEqual(updated.candidate.events,job.candidate.events)
  const unknown=manufacturing.runManufacturingJob(approved,inputs,{...bound,setupPowerKw:null}).job
  assert.equal(unknown.totals[1].energyKWh,null)
  assert.equal(unknown.candidate.summary.kwh,job.candidate.summary.kwh)
  const invalid={...bound,fixtures:[]}
  assert.deepEqual(manufacturing.runManufacturingJob(approved,inputs,invalid).reasons,['SETUP_CONSTRAINT_FAILED'])
  const mismatched={...bound,jobId:'old-approval'}
  assert.deepEqual(manufacturing.runManufacturingJob(approved,inputs,mismatched).reasons,['SETUP_HANDOFF_MISMATCH'])
  const tooLow=structuredClone(bound)
  tooLow.workpiecePose.translationMm[1]-=25
  tooLow.fixtures.forEach(f=>{f.pose.translationMm[1]-=25})
  const out=manufacturing.runManufacturingJob(approved,inputs,tooLow)
  assert.equal(out.job?.checks.find(g=>g.id==='MOTION_ENVELOPE')?.status,'fail',JSON.stringify(out.reasons))
})
