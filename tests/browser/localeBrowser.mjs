import {chromium,expect} from '@playwright/test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'

const live=process.env.GREENOS_LOCALE_URL
const root=fileURLToPath(new URL('../../dist/',import.meta.url))
const entry=live??'https://greenos.local.test/'
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']})
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true})
  let release
  const staged=new Promise(done=>{release=done})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  if(!live){
    const headers=JSON.parse(await readFile(new URL('../../hosting-headers.json',import.meta.url),'utf8'))
    await page.context().route('**/*',async route=>{
      const url=new URL(route.request().url())
      if(url.origin!==new URL(entry).origin){await route.abort();return}
      const f=resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)))
      if(!f.startsWith(resolve(root)+sep)){await route.abort();return}
      if(url.pathname.includes('/assets/index-')&&url.pathname.endsWith('.js'))await staged
      try{await route.fulfill({path:f,headers})}catch{await route.fulfill({status:404,body:''})}
    })
  }
  await page.goto(new URL('?lang=id',entry).href,{waitUntil:'commit'})
  if(!live){
    try {
      const startup=page.locator('#startup')
      await expect(startup).toBeVisible()
      await expect(startup).toHaveCSS('background-color','rgb(0, 0, 0)')
      await expect(startup.getByRole('progressbar')).toBeVisible()
      await expect(startup.locator('.startup-logo')).toHaveJSProperty('complete',true)
      assert.ok(await startup.locator('img').evaluate(i=>i.naturalWidth>0))
      assert.equal(await startup.innerText(),'')
      await expect(page.locator('#root')).toHaveAttribute('inert','')
      await page.screenshot({path:'docs/screenshots/loading-preview.png'})
    } finally {release()}
  }
  await expect(page.locator('#startup')).toBeHidden()
  await expect(page.locator('html')).toHaveAttribute('lang','id')
  await expect(page.getByRole('button',{name:'ID',exact:true})).toHaveAttribute('aria-pressed','true')
  await expect(page.getByRole('heading',{level:1,name:'Studio Jalur'})).toBeVisible()
  await expect(page.getByText(/Biaya ditampilkan dalam rupiah/)).toBeVisible()
  const sections=[
    ['Kompiler Universal','Pemeriksa NC → RMIR'],['Telemetri Edge','riwayat daya'],
    ['Pemanfaatan Material','Pencocokan sisa material'],['Lab Data','Paket teknis v1.0'],
    ['Verifikasi','Penutup kotak roda gigi dengan dua bantalan'],['AI Sumber Daya','Pemakaian alat CNC'],
    ['Studio Penyiapan','Penyusun pencekam'],['Studio CNC','Skenario pemesinan'],
    ['Studio Desain','Masukan proyek'],['Tinjauan Manufaktur','Memori Manufaktur'],
  ]
  for(const [tab,heading] of sections){
    await page.locator('aside').getByRole('button',{name:tab,exact:true}).click()
    await expect(page.getByRole('heading',{name:new RegExp(heading)}).first()).toBeVisible()
  }
  await page.getByLabel('Cari kasus').fill('kepala silinder')
  const matchingCases=page.locator('.mf-memory .row')
  await expect(matchingCases).toHaveCount(1)
  await expect(matchingCases.first()).toContainText('DI-52 · Kepala silinder empat segaris')
  await page.locator('aside').getByRole('button',{name:'Studio Desain',exact:true}).click()
  const design=page.locator('.design-studio')
  await design.getByRole('button',{name:'Muat tolok ukur'}).click()
  await expect(design.getByText(/dua hash sampel lokal terverifikasi/)).toBeVisible({timeout:25000})
  const register=design.locator('.di-register')
  await register.getByRole('button',{name:/REQ-01/}).first().click()
  const kind=design.getByRole('combobox',{name:'Jenis',exact:true})
  await kind.selectOption('flatness')
  await expect(kind).toHaveValue('flatness')
  await expect(kind.getByRole('option',{name:'kerataan',exact:true})).toHaveAttribute('value','flatness')
  await page.getByRole('button',{name:'EN',exact:true}).click()
  await expect(page.locator('html')).toHaveAttribute('lang','en')
  await expect(page.getByRole('heading',{level:1,name:'Design Studio'})).toBeVisible()
  await expect(design.getByRole('combobox',{name:'Kind',exact:true})).toHaveValue('flatness')
  await page.getByRole('button',{name:'日本語',exact:true}).click()
  await expect(page.locator('html')).toHaveAttribute('lang','ja')
  assert.equal(new URL(page.url()).searchParams.get('lang'),'ja')
  await page.getByRole('button',{name:'ID',exact:true}).click()
  await page.goto(new URL('?view=manufacturing',entry).href)
  await expect(page.getByRole('heading',{level:1,name:'Tinjauan Manufaktur'})).toBeVisible()
  await page.setViewportSize({width:390,height:844})
  await expect(page.getByRole('button',{name:'ID',exact:true})).toBeVisible()
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  await page.screenshot({path:'docs/screenshots/indonesian-preview.png',fullPage:false})
  assert.deepEqual(errors,[])
  if(!live){
    const offline=await browser.newPage()
    await offline.goto(new URL('../../Buka-GreenOS.html?lang=id',import.meta.url).href,{waitUntil:'commit'})
    await expect(offline.getByRole('heading',{level:1,name:'Studio Jalur'})).toBeVisible()
    assert.match(await offline.locator('.startup-logo').getAttribute('src'),/^data:image\/jpeg;base64,/)
    await offline.close()
  }
  console.log('Layar muat, logo, 11 tab ID, preservasi nilai formulir, EN/JP, preferensi, seluler, dan build luring lulus.')
} finally {await browser.close()}
