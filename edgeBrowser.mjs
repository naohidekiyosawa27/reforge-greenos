import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium,expect} from '@playwright/test'

const entry=process.env.GREENOS_EDGE_URL??new URL('./Buka-GreenOS.html?lang=en',import.meta.url).href
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']})
try{
  const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:960}})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(entry)
  await page.getByRole('button',{name:'Robotic welding',exact:true}).click()
  const [file]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Export report'}).click()])
  const report=JSON.parse(await readFile(await file.path(),'utf8'))
  const [original,candidate]=report.jobs.map(job=>job.cycleSeconds)
  assert.ok(original>candidate)
  await page.getByRole('button',{name:/^View original/}).click()
  const slider=page.getByRole('slider',{name:'Playback timeline'})
  assert.equal(Number(await slider.getAttribute('max')),original)
  await slider.press('End')
  await page.getByRole('button',{name:'Edge telemetry',exact:true}).click()
  assert.equal(Number(await slider.getAttribute('max')),candidate,
    'Edge playback must end at the optimized job duration after selecting the original toolpath')
  await expect(page.getByText(/^Job complete ·/)).toBeVisible()
  const active=report.eventSeries.candidate.segments.find(segment=>segment.state==='ARC_ON'&&segment.end_s-segment.start_s>.15)
  assert.ok(active)
  await slider.fill(String((active.start_s+active.end_s)/2))
  await expect(page.getByText(/^Processing ·/)).toBeVisible()
  await expect(page.getByRole('heading',{name:active.power_kw.toFixed(1)+' kW',exact:true})).toBeVisible()
  await slider.fill(String(candidate-.2))
  await page.getByRole('button',{name:'Play',exact:true}).click()
  await expect(page.getByText(/^Job complete ·/)).toBeVisible()
  await expect(page.getByRole('heading',{name:'0.0 kW',exact:true})).toBeVisible()
  assert.deepEqual(errors,[])
  console.log(JSON.stringify({original,candidate,activePowerKw:active.power_kw,completionPowerKw:0}))
}finally{await browser.close()}
