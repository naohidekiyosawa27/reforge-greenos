import assert from 'node:assert/strict'
import {after,test} from 'node:test'
import {createServer} from 'vite'

const server=await createServer({server:{middlewareMode:true,ws:false},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'})
after(()=>server.close())
const [edge,engine,{library}]=await Promise.all([
  server.ssrLoadModule('/physicalAi.ts'),server.ssrLoadModule('/engine.ts'),server.ssrLoadModule('/library.ts'),
])
const modes=['Milling','Lathe','Laser','Welding']
const same=(actual,wanted)=>assert.ok(Number.isFinite(actual)&&Math.abs(actual-wanted)<1e-9,`${actual} differs from ${wanted}`)

function fixture(mode){
  const recipe=library[mode].at(-1)
  const run=engine.route(engine.optimize(recipe.ops,mode,recipe.home),mode,recipe.home)
  return {run,plan:edge.createEdgePlan(recipe.id,mode,run.moves)}
}

test('independent synthetic observations and planted deviations exercise four process profiles',()=>{
  const evidence=[]
  for(const [i,mode] of modes.entries()){
    const {run,plan}=fixture(mode)
    const trace=edge.simulateEdgeTrace(plan,'nominal',12711+i)
    const report=edge.inspectEdgeTrace(trace,plan)
    let correct=0
    for(const point of report.points){
      const active=run.moves.find(move=>move.t0<=point.seconds&&point.seconds<move.t1)
      const truth=active?(active.work?'process':'travel'):'standby'
      if(point.phase===truth)correct++
    }
    assert.ok(correct/report.points.length>=.97,JSON.stringify({mode,correct,samples:report.points.length}))
    assert.deepEqual(report.findings,[])
    same(report.energy.coverage,1)
    same(report.reference.energyKWh,run.kwh)
    same(report.energy.plannedForObservedKWh,run.kwh)
    assert.ok(report.model.bands.every(band=>band.samples===96))
    const loaded=edge.inspectEdgeTrace(edge.simulateEdgeTrace(plan,'excess-load',12811+i),plan)
    assert.ok(loaded.findings.some(finding=>finding.kind==='above-reference'))
    const missing=edge.inspectEdgeTrace(edge.simulateEdgeTrace(plan,'packet-loss',12911+i),plan)
    assert.equal(missing.findings.filter(finding=>finding.kind==='signal-gap').length,1)
    assert.ok(missing.energy.coverage<1&&missing.energy.coverage>0)
    evidence.push({mode,jobId:plan.jobId,correct,samples:report.points.length,nominalAlerts:report.findings.length,
      excessDetected:true,gapDetected:true,calibrationSamples:report.model.bands.reduce((sum,band)=>sum+band.samples,0)})
  }
  console.log(JSON.stringify({syntheticHoldout:evidence}))
})

test('energy recomputes from timestamps and matched planned intervals without filling the gap',()=>{
  const {run,plan}=fixture('Laser')
  const trace=edge.simulateEdgeTrace(plan,'packet-loss')
  const report=edge.inspectEdgeTrace(trace,plan)
  let observedS=0,energy=0,reference=0
  const {active,idle}=engine.profiles.Laser
  for(let i=1;i<trace.samples.length;i++){
    const current=trace.samples[i],previous=trace.samples[i-1],seconds=current.seconds-previous.seconds
    if(seconds>trace.sampleIntervalS*1.5+1e-8)continue
    observedS+=seconds
    energy+=previous.powerKw*seconds/3600
    for(const move of run.moves){
      const overlap=Math.max(0,Math.min(current.seconds,move.t1)-Math.max(previous.seconds,move.t0))
      reference+=overlap*(move.work?active:idle)/3600
    }
  }
  same(report.energy.observedS,observedS)
  same(report.energy.observedKWh,energy)
  same(report.energy.plannedForObservedKWh,reference)
  same(report.energy.deltaKWh,energy-reference)
  assert.ok(reference<plan.energyKWh)
})

test('CSV rejects ambiguous inputs and a recorded trace cannot borrow the synthetic model',()=>{
  const {plan}=fixture('Milling')
  const csv=[edge.edgeCsvHeader,
    'demo-milling,recorded,Milling,0.5,0,2.1,ok',
    'demo-milling,recorded,Milling,0.5,0.5,3.8,ok',
    'demo-milling,recorded,Milling,0.5,1,,invalid',
    'demo-milling,recorded,Milling,0.5,1.5,3.8,ok',
  ].join('\r\n')
  const trace=edge.parseEdgeCsv(csv)
  const report=edge.inspectEdgeTrace(trace,plan)
  assert.equal(report.reference,null)
  assert.equal(report.model,null)
  assert.ok(report.points.every(point=>point.phase==='unknown'))
  assert.equal(report.source.declaredSource,'recorded')
  assert.equal(report.reviewOnly,true)
  assert.equal(report.findings.length,1)
  assert.deepEqual(report.findings[0],{kind:'signal-gap',startS:.5,endS:1.5,peakDeltaKw:null})
  same(report.energy.observedKWh,2.1*.5/3600)
  assert.equal(report.energy.plannedForObservedKWh,null)
  assert.deepEqual(edge.parseEdgeCsv(edge.edgeTraceCsv(trace)),trace)
  assert.throws(()=>edge.parseEdgeCsv(csv.replace(',0.5,3.8,ok',',0,3.8,ok')),/out-of-order/)
  assert.throws(()=>edge.parseEdgeCsv(csv.replace(',3.8,ok',',-1,ok')),/Invalid/)
  assert.throws(()=>edge.parseEdgeCsv(csv.replace('power_kw','watts')),/header/)
  assert.throws(()=>edge.parseEdgeCsv(csv.replace(',Milling,',' ,Invalid,')),/Invalid/)
  const zeroCoverage=edge.inspectEdgeTrace({...trace,samples:trace.samples.map(sample=>({...sample,powerKw:null}))},null)
  assert.equal(zeroCoverage.energy.observedKWh,null)
  assert.equal(edge.estimateEdgeState(2.2,[
    {phase:'travel',minKw:1.8,maxKw:2.4,samples:96},{phase:'process',minKw:2.1,maxKw:3.4,samples:96},
  ]),'unknown')
})

function reviewedPlan(){
  return edge.compilePlan('part-review','Milling','demo-vmc',[
    {startS:0,endS:5,powerKw:1.85,phase:'travel',operationId:'FACE',eventId:1},
    {startS:5,endS:19,powerKw:3.25,phase:'process',operationId:'FACE',eventId:2},
    {startS:19,endS:22,powerKw:1.85,phase:'travel',operationId:'FACE',eventId:3},
  ],{runId:'reference-only',designSnapshot:'part-r7',approvedAt:'2027-01-15T00:00:00Z',setupId:'fixture-a',setupRevision:2})
}

test('linked residual calibration abstains at transitions and names the event for sustained load deviation',()=>{
  const plan=reviewedPlan()
  const clean=edge.inspectEdgeTrace(edge.simulateEdgeTrace(plan,'clock-offset'),plan)
  assert.equal(clean.model.kind,'event-residual')
  assert.ok(clean.timing.transitionSamples>0)
  assert.deepEqual(clean.findings,[])
  assert.ok(clean.points.filter(point=>point.comparison==='transition').every(point=>point.eventId===null&&point.deviation===null))
  const above=edge.inspectEdgeTrace(edge.simulateEdgeTrace(plan,'excess-load'),plan)
  assert.ok(above.findings.some(row=>row.kind==='above-reference'&&row.eventId===2&&row.operationId==='FACE'))
  same(above.energy.referenceCoverage,1)
  same(above.energy.plannedForObservedKWh,plan.energyKWh)
})

test('paired recordings reject stale identity and reconcile only overlapping valid time',()=>{
  const plan=reviewedPlan()
  const synthetic=edge.simulateEdgeTrace(plan,'nominal')
  const complete={...synthetic,source:'recorded',samples:[
    ...synthetic.samples.map(sample=>({...sample,powerKw:2})),{seconds:22.5,powerKw:2},{seconds:23,powerKw:2},
  ]}
  const read=value=>edge.parseEdgeRecording(edge.edgeRecordingJson(value),plan)
  assert.throws(()=>read({...complete,job:{...complete.job,binding:{...complete.job.binding,setupRevision:3}}}),/does not match/)
  assert.throws(()=>read({...complete,job:{...complete.job,binding:{...complete.job.binding,runId:'wrong'}}}),/does not match/)
  assert.throws(()=>read({...complete,machineId:'other-vmc'}),/does not match/)
  const report=edge.inspectEdgeTrace(read(complete),plan)
  assert.equal(report.model,null)
  assert.equal(report.timing.cycleDeltaS,1)
  same(report.energy.observedKWh,46/3600)
  same(report.energy.matchedObservedKWh,44/3600)
  same(report.energy.deltaKWh,44/3600-plan.energyKWh)
  assert.ok(report.points.some(point=>point.comparison==='outside-reference'))
  const partial=read({...complete,job:{...complete.job,window:'partial'},samples:complete.samples.filter(sample=>sample.seconds>=6&&sample.seconds<=11)})
  const clipped=edge.inspectEdgeTrace(partial,plan)
  assert.equal(clipped.timing.cycleDeltaS,null)
  same(clipped.energy.referenceCoverage,5/22)
  same(clipped.energy.plannedForObservedKWh,5*3.25/3600)
  assert.throws(()=>read({...partial,job:{...partial.job,window:'complete-cycle'}}),/begin at zero/)
})
