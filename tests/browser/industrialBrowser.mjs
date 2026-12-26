import assert from 'node:assert/strict'
import {chromium,expect} from '@playwright/test'

const entry=process.env.GREENOS_VISUAL_URL??new URL('../../Buka-GreenOS.html?lang=en',import.meta.url).href
const browser=await chromium.launch({channel:process.env.GREENOS_BROWSER_CHANNEL??'chrome',headless:true,args:[
  '--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader',
]})
try{
  const page=await browser.newPage({viewport:{width:1280,height:920},reducedMotion:'reduce',acceptDownloads:true})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(entry)
  await page.getByRole('button',{name:'Manufacturing visuals',exact:true}).click()
  const gallery=page.getByRole('dialog',{name:'Manufacturing visuals'})
  const preview=gallery.locator('.iv-motion')
  const timeline=gallery.getByRole('slider',{name:'Motion timeline'})
  const nav=gallery.getByRole('navigation')
  for(const name of ['CNC milling','CNC lathe','Fiber laser','Robot welding','CNC tools','Jigs and fixtures','Engine block','Sheet remnant','REFORGE Edge']){
    await nav.getByRole('button',{name,exact:true}).click()
    await expect(timeline).toBeEnabled({timeout:30_000})
    assert.ok(Math.abs(Number(await timeline.getAttribute('max'))-6)<.1)
    await expect(preview.locator('canvas')).toBeVisible()
    const initial=await preview.screenshot()
    await timeline.focus()
    await page.keyboard.press('PageUp')
    await page.keyboard.press('PageUp')
    assert.ok(Number(await timeline.inputValue())>0)
    await expect.poll(async()=>initial.equals(await preview.screenshot()),{timeout:8000}).toBe(false)
    console.log('Verified motion:',name)
  }
  await nav.getByRole('button',{name:'Fiber laser',exact:true}).click()
  await expect(timeline).toBeEnabled()
  await gallery.getByRole('button',{name:'Play motion'}).click()
  await expect.poll(async()=>Number(await timeline.inputValue())).toBeGreaterThan(.1)
  await gallery.getByRole('button',{name:'Pause motion'}).click()
  await gallery.getByRole('button',{name:'Reset view'}).click()
  if(process.env.GREENOS_VISUAL_SCREENSHOT)await gallery.screenshot({path:process.env.GREENOS_VISUAL_SCREENSHOT})
  await gallery.getByRole('button',{name:'HD image',exact:true}).click()
  const photo=gallery.locator('img')
  await expect.poll(()=>photo.evaluate(img=>img.naturalWidth)).toBe(1920)
  const [download]=await Promise.all([page.waitForEvent('download'),gallery.getByRole('link',{name:'Save image'}).click()])
  assert.equal(download.suggestedFilename(),'REFORGE-laser.jpg')
  await page.keyboard.press('Escape')
  await expect(gallery).toBeHidden()
  await page.setViewportSize({width:390,height:844})
  await page.getByRole('button',{name:'日本語'}).click()
  await page.getByRole('button',{name:'製造機器ビジュアル'}).click()
  const mobile=page.getByRole('dialog',{name:'製造機器ビジュアル'})
  await expect(mobile).toBeVisible()
  assert.ok(await mobile.evaluate(node=>node.scrollWidth<=node.clientWidth+1))
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
}
