import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {chromium,expect} from '@playwright/test'

const hosted=process.argv.includes('--static')
const build=hosted?'static':'offline'
const start=hosted?'https://greenos.local.test/?view=manufacturing&lang=en':
  new URL('./Buka-GreenOS.html?view=manufacturing&lang=en',import.meta.url).href
const evidence=process.env.REFORGE_ALPHA_EVIDENCE_DIR
const expected=JSON.parse(await readFile(new URL('./design-fixtures/expected.json',import.meta.url),'utf8'))
  .fixtures.find(row=>row.id==='DI-01')
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']})
const close=(actual,reference)=>assert.ok(Number.isFinite(actual)&&Math.abs(actual-reference)<1e-8,`${actual} ≠ ${reference}`)

function reconcile(report){
  const linked=report.linkedSetup
  assert.deepEqual(report.inputHashes,[expected.hashes['DI-01.pdf'],expected.hashes['DI-01.step']])
  assert.deepEqual(report.reviewPlan.operations.map(op=>op.id),linked.operations.map(op=>op.planOperationId))
  assert.equal(report.reviewPlan.snapshotId,report.audit.approvedDesign)
  assert.equal(linked.setup.jobId,report.audit.approvedDesign)
  assert.equal(linked.setup.geometryId,'DI-01')
  assert.deepEqual(linked.setup.stockDimensionsMm,[100,70,11])
  assert.equal(linked.fixtureBoxesAtStock.length,3)
  assert.deepEqual(linked.fixtureBoxesAtStock,report.setups[0].fixtures)
  assert.ok(linked.fixtureBoxesAtStock.every(box=>box.min[2]===-10&&box.max[2]===0))
  assert.deepEqual(report.checks.filter(check=>check.status==='fail'),[])
  assert.equal(report.checks.find(check=>check.id==='SETUP_HANDOFF').status,'pass')
  assert.equal(report.checks.find(check=>check.id==='WORKHOLDING').status,'unknown')
  assert.equal(report.checks.find(check=>check.id==='QUALITY').status,'unknown')
  assert.equal(report.approvalState,'review-only')
  assert.equal(report.productionExport,false)
  const setup=linked.setupEvents.reduce((sum,event)=>{
    close(event.startS,sum.time)
    close(event.durationS,event.endS-event.startS)
    return {time:event.endS,energy:sum.energy+event.machinePowerKw*(event.endS-event.startS)/3600}
  },{time:0,energy:0})
  close(linked.setupSummary.durationS,setup.time)
  close(linked.setupSummary.energyKWh,setup.energy)
  const plans=new Map(report.reviewPlan.operations.map(op=>[op.id,op]))
  const initial=linked.setup.stockDimensionsMm.reduce((volume,v)=>volume*v,1)
  const runs=['baseline','candidate'].map(name=>{
    const run=report[name],committed=new Set()
    let stock=initial
    for(const op of run.operations){
      const plan=plans.get(op.planOperationId)
      assert.deepEqual(op.featureIds,[plan.featureId])
      assert.deepEqual(op.requirementIds,plan.requirementIds)
      assert.equal(op.toolId,plan.toolId)
      assert.ok(plan.requires.every(id=>committed.has(id)))
      assert.equal(op.setupId,linked.setup.id)
      assert.equal(op.setupRevision,linked.setup.revision)
      close(stock,op.stockBeforeMm3)
      const events=run.events.filter(event=>event.operationId===op.id)
      assert.ok(events.length>0)
      stock-=events.reduce((sum,event)=>sum+event.removedMm3,0)
      close(stock,op.stockAfterMm3)
      committed.add(plan.id)
    }
    assert.equal(committed.size,plans.size)
    const replay=run.events.reduce((sum,event)=>{
      close(event.t0_s,sum.time)
      assert.ok(event.t1_s>=event.t0_s&&Number.isFinite(event.powerKw))
      return {time:event.t1_s,energy:sum.energy+event.powerKw*(event.t1_s-event.t0_s)/3600,
        removed:sum.removed+event.removedMm3}
    },{time:0,energy:0,removed:0})
    close(run.summary.duration,replay.time)
    close(run.summary.kwh,replay.energy)
    close(initial-stock,replay.removed)
    assert.ok(replay.removed>0)
    const total=report.totals.find(row=>row.id===name)
    close(total.durationS,setup.time+replay.time)
    close(total.energyKWh,setup.energy+replay.energy)
    close(total.removedMm3,replay.removed)
    assert.equal(report.totalElectricityCost.currency,'IDR')
    close(report.totalElectricityCost[name],total.energyKWh*report.totalElectricityCost.ratePerKWh)
    return {order:run.operations.map(op=>op.id),events:run.events.length,cycleS:replay.time,cycleKWh:replay.energy,
      totalS:total.durationS,totalKWh:total.energyKWh,removedMm3:replay.removed,electricityIdr:report.totalElectricityCost[name]}
  })
  close(runs[0].removedMm3,runs[1].removedMm3)
  assert.ok(runs[1].totalS<runs[0].totalS)
  return {revision:linked.setup.revision,setup,runs}
}

try{
  if(evidence)await mkdir(evidence,{recursive:true})
  const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:1000}})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  if(hosted){
    const root=fileURLToPath(new URL('./dist/',import.meta.url))
    const headers=JSON.parse(await readFile(new URL('./hosting-headers.json',import.meta.url),'utf8'))
    await page.context().route('**/*',async route=>{
      const url=new URL(route.request().url())
      const file=resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)))
      if(url.origin!==new URL(start).origin||!file.startsWith(resolve(root)+sep)){await route.abort();return}
      await route.fulfill({path:file,headers})
    })
  }
  await page.goto(start)
  const studio=page.locator('.design-studio'),review=page.locator('.mf-review'),setup=page.locator('.setup-studio')
  await review.getByRole('button',{name:'Open Design Studio'}).click()
  await studio.getByRole('combobox',{name:'Benchmark case'}).selectOption('DI-01')
  await studio.getByRole('button',{name:'Load benchmark'}).click()
  await expect(studio.getByText('DI-01 · two local fixture hashes verified',{exact:true})).toBeVisible({timeout:25000})
  await studio.getByLabel('Reviewer name').fill('Alpha integration benchmark')
  await studio.getByLabel('Project authority').selectOption('drawing')
  for(const id of ['REQ-01','REQ-02']){
    await studio.locator('.di-register').getByRole('button',{name:new RegExp(id)}).first().click()
    await studio.getByRole('button',{name:'Confirm selected links'}).click()
    await studio.getByRole('button',{name:'Approve requirement'}).click()
  }
  await studio.getByRole('button',{name:'Use synthetic CAPP inputs'}).click()
  await studio.getByRole('button',{name:'Approve design snapshot'}).click()
  await studio.getByRole('button',{name:'Send review to Setup Studio'}).click()
  const prepare=page.getByRole('button',{name:'Prepare setup from CAPP'})
  await prepare.click()
  const send=setup.getByRole('button',{name:'Send setup to Manufacturing Review'})
  await expect(setup.getByText('100 × 70 × 11',{exact:true})).toBeVisible()
  await expect(setup.locator('canvas')).toBeVisible()
  await expect(send).toBeEnabled()
  if(evidence&&hosted)await setup.locator('.su-grid').first().screenshot({path:join(evidence,'01-setup-studio.png')})
  await send.click()
  const exportButton=review.getByRole('button',{name:'Export manufacturing review'})
  async function downloadReport(){
    await expect(exportButton).toBeVisible({timeout:18000})
    const [file]=await Promise.all([page.waitForEvent('download'),exportButton.click()])
    return JSON.parse(await readFile(await file.path(),'utf8'))
  }
  await expect(review.getByRole('heading',{name:'Stock and toolpath replay'})).toBeVisible({timeout:18000})
  await expect(review.locator('canvas')).toBeVisible()
  const timeline=review.getByRole('slider',{name:'Manufacturing timeline'})
  await review.getByRole('button',{name:'Play replay'}).click()
  await expect.poll(async()=>Number(await timeline.inputValue())).toBeGreaterThan(0)
  await review.getByRole('button',{name:'Pause replay'}).click()
  await timeline.press('End')
  await expect.poll(async()=>Number(await timeline.inputValue())).toBeGreaterThan(200)
  if(evidence&&hosted){
    await review.getByRole('heading',{name:'Stock and toolpath replay'}).scrollIntoViewIfNeeded()
    await page.screenshot({path:join(evidence,'02-manufacturing-replay.png')})
  }
  const firstReport=await downloadReport(),first=reconcile(firstReport)
  await expect(review.getByRole('button',{name:'Machine export locked'})).toBeDisabled()
  const comparison=review.getByRole('heading',{name:'Resource comparison'}).locator('..')
  await expect(comparison.locator('.row').filter({hasText:/^Setup \+ cycle time/})).toContainText(
    first.runs.map(run=>run.totalS.toFixed(2)).join(' → ')+' s')
  if(evidence&&hosted)await comparison.locator('..').screenshot({path:join(evidence,'03-capp-and-totals.png')})

  const edge=page.getByRole('region',{name:'Physical AI · Edge observer'})
  const openEdge=()=>review.getByRole('button',{name:'Review candidate in Edge'}).click()
  async function edgeDownload(name){
    const [download]=await Promise.all([page.waitForEvent('download'),edge.getByRole('button',{name,exact:true}).click()])
    return JSON.parse(await readFile(await download.path(),'utf8'))
  }
  const evidenceReport=()=>edgeDownload('Export Edge evidence')
  async function uploadRecording(recording){
    await edge.getByLabel('Import recording').setInputFiles({
      name:'paired-recording.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(recording)),
    })
  }
  await openEdge()
  const nominalEdge=await evidenceReport()
  assert.equal(nominalEdge.reference.jobId,firstReport.id)
  assert.equal(nominalEdge.reference.spans.length,firstReport.candidate.events.length)
  assert.equal(nominalEdge.reference.binding.setupRevision,first.revision)
  assert.equal(nominalEdge.reference.binding.designSnapshot,firstReport.audit.approvedDesign)
  close(nominalEdge.reference.energyKWh,firstReport.candidate.summary.kwh)
  await edge.getByLabel('Sensor scenario').selectOption('clock-offset')
  const shiftedEdge=await evidenceReport()
  assert.ok(shiftedEdge.timing.transitionSamples>0)
  assert.equal(shiftedEdge.findings.filter(row=>row.kind!=='signal-gap').length,0)
  await edge.getByLabel('Sensor scenario').selectOption('excess-load')
  const flag=edge.getByRole('button',{name:/^Above planned load band/}).first()
  await expect(flag).toBeVisible()
  await flag.click()
  const excessEdge=await evidenceReport()
  const overload=excessEdge.findings.find(row=>row.kind==='above-reference')
  const reference=firstReport.candidate.events.find(event=>event.id===overload.eventId)
  assert.equal(overload.operationId,reference.operationId)
  assert.ok(overload.startS>=reference.t0_s&&overload.endS<=reference.t1_s)
  const [recordedEvidence,template]=[excessEdge,await edgeDownload('Download paired JSON')]
  const recording={...template,source:'recorded',samples:[
    ...template.samples,{seconds:template.samples.at(-1).seconds+.5,powerKw:0},
  ]}
  await uploadRecording(recording)
  await expect(edge.getByText(/Recording aligned by declared job/)).toBeVisible()
  const recordedEdge=await evidenceReport()
  close(recordedEdge.timing.cycleDeltaS,.5)
  close(recordedEdge.energy.deltaKWh,recordedEdge.energy.matchedObservedKWh-recordedEdge.energy.plannedForObservedKWh)
  assert.equal(recordedEdge.model,null)
  assert.ok(recordedEdge.reference.binding.runId)
  assert.deepEqual(recordedEdge.findings,[])
  await page.setViewportSize({width:390,height:844})
  await expect(edge.getByText(/Reviewed CNC candidate/)).toBeVisible()
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.setViewportSize({width:1440,height:1000})
  if(evidence&&hosted){
    await edge.getByRole('button',{name:'Back to job replay'}).click()
    await flag.click()
    await edge.screenshot({path:join(evidence,'04-linked-edge.png')})
  }

  await page.getByRole('button',{name:'Setup Studio',exact:true}).click()
  await setup.getByText('Model assumptions',{exact:true}).click()
  const loading=setup.getByLabel('Loading · s')
  await loading.fill('120')
  await loading.press('Tab')
  await page.getByRole('button',{name:'Edge telemetry',exact:true}).click()
  await expect(page.getByRole('alert')).toContainText('The Edge reference expired after a design or setup change.')
  await expect(edge.getByRole('button',{name:'Export Edge evidence'})).toHaveCount(0)
  await page.getByRole('button',{name:'Manufacturing Review',exact:true}).click()
  await expect(review.getByRole('alert')).toContainText('Review and send the current setup')
  await expect(exportButton).toHaveCount(0)
  await review.getByRole('button',{name:'Open Design Studio'}).click()
  await studio.getByRole('button',{name:'Send review to Manufacturing Review'}).click()
  await expect(review.getByRole('alert')).toContainText('Review and send the current setup')
  await expect(exportButton).toHaveCount(0)
  await review.getByRole('button',{name:'Open Setup Studio'}).click()
  await send.click()
  const revisedReport=await downloadReport(),revised=reconcile(revisedReport)
  assert.ok(revised.revision>first.revision)
  close(revised.setup.time-first.setup.time,30)
  close(revised.setup.energy-first.setup.energy,30*2/3600)
  close(revised.runs[1].electricityIdr-first.runs[1].electricityIdr,25)
  assert.deepEqual(revisedReport.candidate.events,firstReport.candidate.events)
  await openEdge()
  const currentEdge=await evidenceReport()
  assert.equal(currentEdge.reference.binding.setupRevision,revised.revision)
  assert.notEqual(currentEdge.reference.binding.runId,recordedEdge.reference.binding.runId)
  await uploadRecording(template)
  await expect(edge.getByRole('alert')).toContainText('Recording does not match this job, design or setup revision.')
  assert.equal((await evidenceReport()).reference.binding.runId,currentEdge.reference.binding.runId)
  await page.getByRole('button',{name:'Manufacturing Review',exact:true}).click()
  await review.getByRole('button',{name:'Open Design Studio'}).click()
  await studio.locator('.di-register').getByRole('button',{name:/REQ-01/}).first().click()
  await studio.getByLabel('Reviewed description').fill('New drawing requirement revision')
  await page.getByRole('button',{name:'Manufacturing Review',exact:true}).click()
  await expect(exportButton).toHaveCount(0)
  await page.getByRole('button',{name:'Setup Studio',exact:true}).click()
  await expect(send).toHaveCount(0)
  assert.deepEqual(errors,[])
  const summary={build,benchmark:'DI-01',sourceHashes:firstReport.inputHashes,first,revised,
    replayControls:true,setupInvalidation:true,designInvalidation:true,productionExportLocked:true,pageErrors:errors,
    edge:{referenceEnergyKWh:nominalEdge.reference.energyKWh,transitionSamples:shiftedEdge.timing.transitionSamples,
      operationId:overload.operationId,eventId:overload.eventId,recordingDeltaS:recordedEdge.timing.cycleDeltaS,
      oldRecordingRejected:true,staleReferenceInvalidated:true}}
  if(evidence)await Promise.all([
    writeFile(join(evidence,build+'-report.json'),JSON.stringify(firstReport,null,2)+'\n'),
    writeFile(join(evidence,build+'-revised-report.json'),JSON.stringify(revisedReport,null,2)+'\n'),
    writeFile(join(evidence,build+'-verification.json'),JSON.stringify(summary,null,2)+'\n'),
    writeFile(join(evidence,build+'-edge-finding.json'),JSON.stringify(recordedEvidence,null,2)+'\n'),
    writeFile(join(evidence,build+'-edge-comparison.json'),JSON.stringify(recordedEdge,null,2)+'\n'),
  ])
  console.log(JSON.stringify(summary))
}finally{await browser.close()}
