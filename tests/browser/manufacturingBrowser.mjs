import {chromium,expect} from '@playwright/test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'

const staticBuild=process.argv.includes('--static')
const url=staticBuild?'https://greenos.local.test/?view=manufacturing&lang=en':process.env.GREENOS_MANUFACTURING_URL??
  new URL('../../Buka-GreenOS.html?view=manufacturing&lang=en',import.meta.url).href
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']})
try{
  const page=await browser.newPage({viewport:{width:1512,height:1050},acceptDownloads:true})
  if(staticBuild){
    const root=fileURLToPath(new URL('../../dist/',import.meta.url))
    const headers=JSON.parse(await readFile(new URL('../../hosting-headers.json',import.meta.url),'utf8'))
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
    await studio.getByRole('button',{name:'Approve design snapshot'}).click()
    await studio.getByRole('button',{name:'Send review to Manufacturing Review'}).click()
    await expect(review.getByRole('heading',{name:'Stock and toolpath replay'})).toBeVisible({timeout:12000})
  }
  async function report(){
    const [file]=await Promise.all([page.waitForEvent('download'),review.getByRole('button',{name:'Export manufacturing review'}).click()])
    return JSON.parse(await readFile(await file.path(),'utf8'))
  }
  await approve('DI-01',['REQ-01','REQ-02'])
  await expect(review.locator('canvas')).toBeVisible({timeout:15000})
  let view=await report()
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
  await page.screenshot({path:'docs/screenshots/manufacturing-desktop.png'})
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
  view=await report()
  assert.ok(view.inputHashes.length===2&&view.baseline.events.length>10)
  assert.ok(view.requirements.some(r=>r.kind==='flatness'))
  await page.setViewportSize({width:390,height:844})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  assert.deepEqual(errors,[])
  console.log('Manufacturing Review passed: Design approvals, paired fixtures, timeline, event exports, rejected fixture, stale snapshots and responsive layout.')
}finally{await browser.close()}
