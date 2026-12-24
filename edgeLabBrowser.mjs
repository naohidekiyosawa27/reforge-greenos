import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {chromium,expect} from '@playwright/test'
import {createEdgeCncLab} from './edge-lab/labServer.mjs'

const folder=process.env.REFORGE_EDGE_LAB_EVIDENCE
const lab=await createEdgeCncLab({simulatorOptions:{speed:5},adapterOptions:{pollMs:80,timeoutMs:500}})
let browser
try{
  if(folder)await mkdir(folder,{recursive:true})
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']})
  const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  const api=async()=> (await fetch(lab.dashboardUrl+'/api/edge/status')).json()
  await page.goto(lab.url+'&lang=en')
  const panel=page.getByRole('region',{name:'CNC controller connection'})
  await expect(panel.getByRole('status')).toHaveText('Adapter connected')
  await expect(panel.getByText('Waiting for simulated job')).toBeVisible()

  lab.simulator.start()
  await expect(panel.getByText('CNC-PILOT-01 · Program FACE-AND-DRILL-DEMO')).toBeVisible()
  await expect(panel.getByText(/Running · Sequence/)).toBeVisible()
  lab.simulator.setAvailable(false)
  await expect(panel.getByRole('status')).toHaveText('Controller disconnected · retrying')
  await expect(panel.getByText('Latest saved readings')).toBeVisible()
  const held=await api()
  assert.ok(held.observations.length>0)
  await expect.poll(async()=> (await api()).connection.failures).toBeGreaterThan(held.connection.failures)
  assert.equal((await api()).observations.length,held.observations.length)
  if(folder)await panel.screenshot({path:join(folder,'controller-disconnected.png')})

  lab.simulator.setAvailable(true)
  await expect(panel.getByRole('status')).toHaveText('Adapter connected')
  await expect(panel.getByText('Complete',{exact:true})).toBeVisible({timeout:15000})
  const result=await api()
  assert.equal(result.job.runId,held.job.runId)
  assert.equal(result.machine.id,'SIM-CNC-01')
  assert.equal(result.access,'read-only')
  assert.equal(result.source,'controller-simulator')
  assert.deepEqual(result.observations.map(sample=>sample.sequence),Array.from({length:53},(_,i)=>i+1))
  assert.deepEqual([...new Set(result.observations.map(sample=>sample.phase))],['rapid','cutting','tool-change','finished'])
  assert.equal(result.summary.durationS,26)
  assert.equal(result.summary.coverage,1)
  assert.equal(result.summary.complete,true)
  const energyKWh=(3*1.85+9*3.1+4*1.55+7*2.7+3*1.85)/3600
  assert.ok(Math.abs(result.summary.energyKWh-energyKWh)<1e-12)
  assert.ok(result.connection.failures>0)
  assert.ok(lab.simulator.requests.every(record=>record.method==='GET'&&record.path==='/v1/cnc/observations'))
  assert.ok(lab.simulator.requests.some(record=>Number(record.after)>0))
  assert.equal((await fetch(lab.controllerUrl+'/v1/cnc/observations',{method:'POST'})).status,405)
  assert.equal((await fetch(lab.dashboardUrl+'/api/edge/status',{method:'POST'})).status,405)

  async function download(name){
    const [file]=await Promise.all([page.waitForEvent('download'),panel.getByRole('button',{name,exact:true}).click()])
    return readFile(await file.path())
  }
  const exported=JSON.parse((await download('Export controller evidence')).toString('utf8'))
  assert.deepEqual(exported.observations,result.observations)
  assert.deepEqual(exported.summary,result.summary)
  assert.equal(exported.dashboardConnection,'connected')
  const csv=await download('Export simulator CSV')
  if(folder){
    await panel.screenshot({path:join(folder,'cnc-live-dashboard.png')})
    await writeFile(join(folder,'cnc-simulator-recording.csv'),csv)
    await writeFile(join(folder,'cnc-controller-evidence.json'),JSON.stringify(exported,null,2)+'\n')
  }

  await page.setViewportSize({width:390,height:844})
  await page.getByRole('button',{name:'ID',exact:true}).click()
  await expect(page.getByRole('region',{name:'Koneksi controller CNC'})).toBeVisible()
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.getByRole('button',{name:'日本語',exact:true}).click()
  await expect(page.getByRole('region',{name:'CNC コントローラー接続'})).toBeVisible()
  await page.getByRole('button',{name:'EN',exact:true}).click()
  await panel.getByRole('button',{name:'Use Path Studio replay'}).click()
  const observer=page.getByRole('region',{name:'Physical AI · Edge observer'})
  await observer.getByLabel('Import telemetry CSV').setInputFiles({name:'simulator.csv',mimeType:'text/csv',buffer:csv})
  await expect(observer.getByText('Imported synthetic trace · SIM-CNC-01')).toBeVisible()
  const [observerFile]=await Promise.all([page.waitForEvent('download'),observer.getByRole('button',{name:'Export Edge evidence'}).click()])
  const copied=JSON.parse(await readFile(await observerFile.path(),'utf8'))
  assert.equal(copied.reference,null)
  assert.ok(Math.abs(copied.energy.observedKWh-energyKWh)<1e-12)
  assert.deepEqual(errors,[])
  const verification={jobId:result.job.id,machineId:result.machine.id,observations:53,cycleS:26,
    energyKWh:result.summary.energyKWh,coverage:result.summary.coverage,connectionRecovered:true,
    readOnlyRequests:true,writeRequestsRejected:true,csvRoundTrip:true,mobileIdJa:true,pageErrors:errors}
  if(folder)await writeFile(join(folder,'VERIFIKASI.json'),JSON.stringify(verification,null,2)+'\n')
  console.log(JSON.stringify(verification))
}finally{
  await browser?.close()
  await lab.close()
}
