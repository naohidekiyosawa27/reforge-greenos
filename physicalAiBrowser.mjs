import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {chromium,expect} from '@playwright/test'

const hosted=process.argv.includes('--static')
const entry=hosted?'https://greenos.local.test/?view=edge&lang=en':
  new URL('./Buka-GreenOS.html?view=edge&lang=en',import.meta.url).href
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']})
const folder=process.env.REFORGE_PHYSICAL_EVIDENCE

try{
  if(folder)await mkdir(folder,{recursive:true})
  const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:1000},locale:'en-US'})
  const errors=[],external=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('request',request=>{
    const url=new URL(request.url())
    if(/^https?:$/.test(url.protocol)&&url.origin!==new URL(entry).origin)external.push(url.origin)
  })
  if(hosted){
    const root=resolve(fileURLToPath(new URL('./dist/',import.meta.url)))
    const headers=JSON.parse(await readFile(new URL('./hosting-headers.json',import.meta.url),'utf8'))
    await page.route('**/*',request=>{
      const url=new URL(request.request().url())
      const file=resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)))
      if(url.origin!==new URL(entry).origin||!file.startsWith(root+sep))return request.abort()
      return request.fulfill({path:file,headers})
    })
  }
  await page.goto(entry)
  await page.getByRole('button',{name:'Robotic welding',exact:true}).click()
  const panel=page.getByRole('region',{name:'Physical AI · Edge observer'})
  await expect(panel.getByText('Synthetic replay · demo-welding')).toBeVisible()
  const exportButton=panel.getByRole('button',{name:'Export Edge evidence'})
  const report=async ()=>{
    const [file]=await Promise.all([page.waitForEvent('download'),exportButton.click()])
    return JSON.parse(await readFile(await file.path(),'utf8'))
  }
  const nominal=await report()
  assert.equal(nominal.reviewOnly,true)
  assert.equal(nominal.source.declaredSource,'synthetic')
  assert.equal(nominal.reference.variant,'optimized')
  assert.ok(nominal.model.bands.every(band=>band.samples===96))
  assert.equal(nominal.findings.length,0)
  for(const [scenario,kind] of [['excess-load','above-reference'],['packet-loss','signal-gap']]){
    await panel.getByLabel('Sensor scenario').selectOption(scenario)
    const name=kind==='above-reference'?/^Above planned load band/:/^Signal gap/
    const finding=panel.getByRole('button',{name}).first()
    await expect(finding).toBeVisible()
    await finding.click()
    const result=await report()
    assert.ok(result.findings.some(row=>row.kind===kind))
    assert.equal(result.replayScenario,scenario)
    if(kind==='above-reference')assert.ok(result.energy.deltaKWh>0)
    if(kind==='signal-gap'){
      assert.ok(result.energy.coverage<1)
      assert.ok(result.energy.plannedForObservedKWh<result.reference.energyKWh)
    }
    if(folder)await writeFile(join(folder,(hosted?'static':'offline')+'-'+scenario+'.json'),JSON.stringify(result,null,2)+'\n')
    if(folder&&hosted&&kind==='above-reference')await panel.screenshot({path:join(folder,'edge-observer.png')})
  }
  const [template]=await Promise.all([page.waitForEvent('download'),panel.getByRole('button',{name:'Download CSV template'}).click()])
  assert.match(await readFile(await template.path(),'utf8'),/^machine_id,source,process,sample_interval_s,t_s,power_kw,quality\n/)
  const upload=panel.getByLabel('Import telemetry CSV')
  await upload.setInputFiles({name:'recording.csv',mimeType:'text/csv',buffer:Buffer.from(
    'machine_id,source,process,sample_interval_s,t_s,power_kw,quality\n'+
    'KYM-DEMO-A,recorded,Welding,0.5,0,1.2,ok\n'+
    'KYM-DEMO-A,recorded,Welding,0.5,0.5,1.5,ok\n'+
    'KYM-DEMO-A,recorded,Welding,0.5,1,1.8,ok\n',
  )})
  await expect(panel.getByText('Imported recording · KYM-DEMO-A')).toBeVisible()
  const recording=await report()
  assert.equal(recording.source.declaredSource,'recorded')
  assert.equal(recording.model,null)
  assert.equal(recording.reference,null)
  assert.ok(recording.points.every(point=>point.phase==='unknown'))
  assert.ok(Math.abs(recording.energy.observedKWh-(1.2+1.5)*.5/3600)<1e-12)
  await upload.setInputFiles({name:'incorrect.csv',mimeType:'text/csv',buffer:Buffer.from('bad,header\nvalue,1')})
  await expect(panel.getByRole('alert')).toContainText('Check the telemetry CSV format.')
  await expect(panel.getByText('Imported recording · KYM-DEMO-A')).toBeVisible()
  await panel.getByRole('button',{name:'Back to job replay'}).click()
  await expect(panel.getByText('Synthetic replay · demo-welding')).toBeVisible()
  await page.setViewportSize({width:390,height:844})
  await page.getByRole('button',{name:'ID',exact:true}).click()
  await expect(page.getByRole('region',{name:'Physical AI · Pemantau Edge'})).toBeVisible()
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.getByRole('button',{name:'日本語',exact:true}).click()
  await expect(page.getByRole('region',{name:'Physical AI · エッジモニター'})).toBeVisible()
  assert.deepEqual(errors,[])
  assert.deepEqual(external,[])
  if(folder)await writeFile(join(folder,(hosted?'static':'offline')+'-recording.json'),JSON.stringify(recording,null,2)+'\n')
  console.log(`${hosted?'Static':'Offline'} Physical AI replay passed: load deviations, gaps, CSV validation, energy, abstention, ID/JP and mobile.`)
}finally{await browser.close()}
