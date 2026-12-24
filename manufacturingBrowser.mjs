import {chromium,expect} from '@playwright/test'
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'

const staticBuild=process.argv.includes('--static')
const url=staticBuild?'https://greenos.local.test/?view=manufacturing&lang=en':process.env.GREENOS_MANUFACTURING_URL??
  new URL('./Buka-GreenOS.html?view=manufacturing&lang=en',import.meta.url).href
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']})
try{
  const page=await browser.newPage({viewport:{width:1512,height:1050},acceptDownloads:true})
  if(staticBuild){
    const root=fileURLToPath(new URL('./dist/',import.meta.url))
    const headers=JSON.parse(await readFile(new URL('./hosting-headers.json',import.meta.url),'utf8'))
    await page.context().route('**/*',async route=>{
      const u=new URL(route.request().url())
      if(u.origin!==new URL(url).origin){await route.abort();return}
      const file=resolve(root,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)))
      if(!file.startsWith(resolve(root)+sep)){await route.abort();return}
      await route.fulfill({path:file,headers})
    })
  }
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(url)
  const review=page.locator('.mf-review'),studio=page.locator('.design-studio')
  await expect(review.getByRole('heading',{name:'Manufacturing Memory'})).toBeVisible()
  await review.getByLabel('Search cases').fill('cylinder head')
  await expect(review.getByText('DI-52 · Inline-four cylinder head')).toBeVisible()
  await review.getByLabel('Search cases').fill('')
  await review.getByRole('button',{name:'Open Design Studio'}).click()
  const sendReview=()=>studio.getByRole('button',{name:'Send review to Manufacturing Review'}).click()
  async function approve(id,records){
    await studio.getByRole('combobox',{name:'Benchmark case'}).selectOption(id)
    await studio.getByRole('button',{name:'Load benchmark'}).click()
    await expect(studio.getByText(id+' · two local fixture hashes verified',{exact:true})).toBeVisible({timeout:25000})
    await studio.getByLabel('Reviewer name').fill('Browser verification')
    await studio.getByLabel('Project authority').selectOption('drawing')
    for(const id of records){
      await studio.locator('.di-register').getByRole('button',{name:new RegExp(id)}).first().click()
      await studio.getByRole('button',{name:'Confirm selected links'}).click()
      await studio.getByRole('button',{name:'Approve requirement'}).click()
    }
    await studio.getByRole('button',{name:'Use synthetic CAPP inputs'}).click()
    await studio.getByRole('button',{name:'Approve design snapshot'}).click()
  }
  async function report(){
    const [file]=await Promise.all([page.waitForEvent('download'),review.getByRole('button',{name:'Export manufacturing review'}).click()])
    return JSON.parse(await readFile(await file.path(),'utf8'))
  }
  async function captureEventReport(name,download){
    const folder=process.env.REFORGE_EVENT_EXPORT_DIR
    if(!folder)return
    const resource=review.getByRole('heading',{name:'Resource comparison'}).locator('..')
    const display={}
    for(const label of ['Cycle time','Electricity','Removed stock','Specific energy','Cycle electricity cost']){
      const row=resource.locator('.row').filter({hasText:new RegExp('^'+label)})
      display[label]=await row.locator('b').innerText()
    }
    await writeFile(join(folder,name+'.json'),JSON.stringify({report:download,display}))
  }
  function planEvidence(id,view){
    const expected=new Map(view.reviewPlan.operations.map(op=>[op.id,op]))
    assert.equal(view.checks.find(check=>check.id==='CAPP_HANDOFF').status,'pass')
    assert.equal(view.reviewPlan.state,'review-only')
    const runs=['baseline','candidate'].map(key=>{
      const run=view[key]
      const completed=new Set()
      let lastEnd=0,nextEvent=0
      const operations=run.operations.map(op=>{
        const reviewed=expected.get(op.planOperationId)
        assert.ok(reviewed)
        assert.deepEqual([op.featureIds,op.toolId,op.requirementIds],[[reviewed.featureId],reviewed.toolId,reviewed.requirementIds])
        assert.ok(reviewed.requires.every(id=>completed.has(id)))
        completed.add(reviewed.id)
        const start=lastEnd
        let count=0
        while(run.events[nextEvent]?.operationId===op.id){
          const event=run.events[nextEvent++]
          assert.ok(Math.abs(lastEnd-event.t0_s)<1e-8&&event.t1_s>=event.t0_s)
          lastEnd=event.t1_s
          count++
        }
        assert.ok(count>0&&lastEnd>start)
        return {id:reviewed.id,replayOperationId:op.id,rule:op.ruleId,after:reviewed.requires,
          featureIds:op.featureIds,requirementIds:op.requirementIds,tool:op.toolId,start_s:start,end_s:lastEnd,eventCount:count}
      })
      assert.equal(completed.size,expected.size)
      assert.equal(run.events.length,nextEvent)
      assert.ok(Math.abs(lastEnd-run.summary.duration)<1e-8)
      return {id:key,cycle_s:lastEnd,energy_kwh:run.summary.kwh,removed_mm3:run.summary.removed,operations}
    })
    return {id,inputHashes:view.inputHashes,machine:view.machineProfileId,reviewState:view.approvalState,runs}
  }
  await approve('DI-01',['REQ-01','REQ-02'])
  await sendReview()
  await expect(review.getByRole('heading',{name:'Stock and toolpath replay'})).toBeVisible({timeout:12000})
  await expect(review.locator('canvas')).toBeVisible({timeout:15000})
  let view=await report()
  await captureEventReport('manufacturing-di01',view)
  const plate=planEvidence('DI-01',view)
  assert.equal(view.checks.find(g=>g.id==='MOTION_ENVELOPE').status,'pass')
  assert.equal(view.checks.find(g=>g.id==='EVENT_RECONCILIATION').status,'pass')
  assert.ok(view.metrics[1].cycle.value<view.metrics[0].cycle.value)
  assert.equal(view.productionExport,false)
  assert.equal(view.metrics[1].specific.value,null)
  await expect(review.getByRole('button',{name:'Machine export locked'})).toBeDisabled()
  await review.getByRole('button',{name:'Baseline',exact:true}).click()
  await expect(review.getByRole('button',{name:'Baseline',exact:true})).toHaveAttribute('aria-pressed','true')
  await review.getByRole('button',{name:'Candidate',exact:true}).click()
  await review.getByLabel('Manufacturing timeline').focus()
  await page.keyboard.press('End')
  await review.getByLabel('Manufacturing timeline').blur()
  await page.evaluate(()=>window.scrollTo(0,0))
  await page.screenshot({path:'manufacturing-desktop.png'})
  await review.getByLabel('Fixture scenario').selectOption('interference')
  await expect(review.getByText('Rejected alternatives',{exact:true})).toBeVisible()
  view=await report()
  assert.equal(view.checks.find(g=>g.id==='MOTION_ENVELOPE').status,'fail')
  await review.getByLabel('Friction coefficient').selectOption('')
  await expect(review.locator('.row').filter({hasText:'Synthetic normal load and lateral demand.'}).getByText('UNKNOWN',{exact:true})).toBeVisible()
  await review.getByRole('button',{name:'Open Design Studio'}).click()
  await studio.locator('.di-register').getByRole('button',{name:/REQ-01/}).first().click()
  await studio.getByLabel('Reviewed description').fill('Stale approval check')
  await page.getByRole('button',{name:'Manufacturing Review',exact:true}).click()
  await expect(review.getByRole('button',{name:'Export manufacturing review'})).toHaveCount(0)
  await review.getByRole('button',{name:'Open Design Studio'}).click()
  await approve('DI-12',['REQ-01','REQ-02','REQ-03'])
  await studio.getByLabel('Minimum demonstrated tolerance band · mm').fill('0.08')
  await sendReview()
  await expect(review.getByRole('alert')).toContainText('REQ-03 · Requirement tighter than entered capability.')
  await expect(review.getByRole('heading',{name:'Stock and toolpath replay'})).toHaveCount(0)
  await expect(review.getByRole('button',{name:'Export manufacturing review'})).toHaveCount(0)
  await review.getByRole('button',{name:'Open Design Studio'}).click()
  await studio.getByRole('button',{name:'Use synthetic CAPP inputs'}).click()
  await sendReview()
  await expect(review.getByRole('heading',{name:'Stock and toolpath replay'})).toBeVisible({timeout:12000})
  view=await report()
  const pocket=planEvidence('DI-12',view)
  if(process.env.REFORGE_EVENT_EXPORT_DIR){
    await review.getByLabel('Accepted parts assumption').selectOption('1')
    await expect(review.getByRole('button',{name:'Export manufacturing review'})).toBeVisible()
    await captureEventReport('manufacturing-di12-accepted',await report())
    const [laser]=await Promise.all([page.waitForEvent('download'),review.getByRole('button',{name:'Export laser events'}).click()])
    await writeFile(join(process.env.REFORGE_EVENT_EXPORT_DIR,'manufacturing-laser.json'),await readFile(await laser.path()))
  }
  assert.ok(view.inputHashes.length===2&&view.baseline.events.length>10)
  assert.ok(view.requirements.some(r=>r.kind==='flatness'))
  await page.setViewportSize({width:390,height:844})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  assert.deepEqual(errors,[])
  if(process.env.REFORGE_CAPP_EVIDENCE)await writeFile(process.env.REFORGE_CAPP_EVIDENCE,
    JSON.stringify({build:staticBuild?'static':'offline',cases:[plate,pocket],
      controls:{staleApproval:'blocked',toleranceCapacity:'blocked',obstructedFixture:'motion check failed'}},null,2)+'\n')
  console.log('Manufacturing Review passed: Design approvals, paired fixtures, timeline, event exports, rejected fixture, stale snapshots and responsive layout.')
}finally{await browser.close()}
