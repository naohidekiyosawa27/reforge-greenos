import {chromium,expect} from '@playwright/test'
import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises'
import {resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'

const [output,variant]=process.argv.slice(2)
if(!output||!['offline','static'].includes(variant))throw Error('Use: capture-event-reports.mjs DIRECTORY offline|static')
await mkdir(output,{recursive:true})
const app=new URL(variant==='static'?'https://greenos.local.test/':'../../Buka-GreenOS.html',import.meta.url)
app.searchParams.set('lang','en')
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']})
const page=await browser.newPage({viewport:{width:1370,height:960},acceptDownloads:true,locale:'en-US'})
const errors=[]
page.on('pageerror',error=>errors.push(error.message))
if(variant==='static'){
  const root=fileURLToPath(new URL('../../dist/',import.meta.url))
  const headers=JSON.parse(await readFile(new URL('../../hosting-headers.json',import.meta.url),'utf8'))
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    const path=resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)))
    if(url.origin!==app.origin||!path.startsWith(resolve(root)+sep))return route.abort()
    return route.fulfill({path,headers})
  })
}
const button=name=>page.getByRole('button',{name,exact:true})
async function save(name,locator,display={}){
  const [file]=await Promise.all([page.waitForEvent('download'),locator.click()])
  await copyFile(await file.path(),resolve(output,name))
  if(Object.keys(display).length)await writeFile(resolve(output,name+'.display.json'),JSON.stringify(display))
}
async function pathReport(name){
  const display={monthlySavings:await page.locator('.money').innerText(),
    kpiRows:await page.locator('.indexgrid strong').allTextContents()}
  await save(name+'.json',button('Export report'),display)
}
const label=(name)=>page.getByLabel(name,{exact:true})
async function enter(name,value){
  const field=label(name)
  await field.fill(String(value))
  await field.press('Tab')
}

try{
  await page.goto(app.href)
  await page.getByTitle('Adjust assumptions').click()
  await enter('Jobs / month',320)
  await enter('Electricity rate · IDR/kWh',1850)
  await enter('Accepted yield %',82)
  await enter('kg CO₂e / kWh',.67)
  await enter('Investment · IDR',120000)
  for(const [mode,geometry,name] of [
    ['CNC milling','CNC-10','path-milling'],['CNC lathe','LAT-06','path-lathe'],
    ['Laser cutting','LAS-06','path-laser'],['Robotic welding','default','path-weld'],
  ]){
    await button(mode).click()
    await label('Geometry').selectOption(geometry)
    if(mode==='Laser cutting'){
      await button('Resource AI').click()
      await enter('Gas flow · Nm³/h',45)
      await enter('Travel with gas on · %',60)
      await enter('Gas price · IDR/Nm³',11200)
      await button('Path studio').click()
    }
    await pathReport(name)
  }
  await button('Verification').click()
  await save('path-weld-audit.zip',button('Download audit ZIP'))
  await button('Path studio').click()
  await button('日本語').click()
  await expect(page.locator('html')).toHaveAttribute('lang','ja')
  await save('path-weld-jpy.json',button('レポートを出力'),{monthlySavings:await page.locator('.money').innerText(),
    kpiRows:await page.locator('.indexgrid strong').allTextContents()})
  await button('EN').click()
  await enter('Jobs / month',0)
  await enter('Investment · IDR',0)
  await pathReport('path-zero-volume')
  await button('Laser cutting').click()
  await button('Resource AI').click()
  await enter('Travel with gas on · %',0)
  await button('Path studio').click()
  await enter('Jobs / month',320)
  await pathReport('path-laser-valve-off')

  await button('CNC Studio').click()
  const studio=page.locator('.cnc-studio')
  await expect(studio.getByRole('heading',{name:'Machine state'})).toBeVisible()
  await studio.getByText('Engineering inputs',{exact:true}).click()
  await studio.getByRole('checkbox',{name:'Enable Taylor tool-life scenario'}).check()
  await enter('Replacement cost assumption · IDR per tool',175000)
  const batchTitle='Batch time, specific energy and cost scenario'
  await expect(studio.getByText(batchTitle,{exact:true})).toBeVisible()
  await studio.getByText(batchTitle,{exact:true}).click()
  for(const [field,value] of [
    ['Batch attempts',6],['Assumed accepted parts',5],['Setup · s',80],['Setup energy · kWh',.18],
    ['Rework · s',23],['Rework energy · kWh',.07],['Electricity per kWh · IDR',1850],
    ['Material per batch · IDR',235000],['Labor per batch · IDR',87000],['Rework cost per batch · IDR',12000],['Setup cost per batch · IDR',45000],
  ])await enter(field,value)
  const batchDisplay=async()=>{
    const fields=['Batch time · s','Batch electricity · kWh','Electricity per accepted part · kWh','Batch cost']
    const values=Object.fromEntries(await Promise.all(fields.map(async name=>[name,
      await studio.locator('.row').filter({hasText:name}).locator('b').innerText()])))
    const decimalSeparator=await page.evaluate(()=>Intl.NumberFormat().formatToParts(1.5).find(part=>part.type==='decimal').value)
    return {...values,decimalSeparator}
  }
  await save('cnc-batch.json',button('Export study JSON'),await batchDisplay())
  await enter('Assumed accepted parts',0)
  await save('cnc-zero-accepted.json',button('Export study JSON'),await batchDisplay())
  await enter('Assumed accepted parts',5)
  await enter('Rework energy · kWh','')
  await save('cnc-unknown-rework.json',button('Export study JSON'),await batchDisplay())
  await enter('Rework energy · kWh',.07)
  await studio.getByRole('combobox',{name:'Machine profile'}).selectOption('haas-vf2')
  await expect(studio.getByText('Electricity estimate · kWh').locator('b')).toHaveText('N/A')
  await save('cnc-unknown-power.json',button('Export study JSON'))
  if(errors.length)throw Error(errors.join('\n'))
  console.log('Captured Path Studio and CNC Studio reports from the '+variant+' build.')
}finally{await browser.close()}
