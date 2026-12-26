import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {chromium,expect} from '@playwright/test'

const fixture=name=>fileURLToPath(new URL(`../../design-fixtures/${name}`,import.meta.url))
const url=new URL('../../Buka-GreenOS.html?view=design&lang=en',import.meta.url).href
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
  const page=await browser.newPage({viewport:{width:1440,height:960},acceptDownloads:true})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(url)
  await page.getByLabel('Upload drawing',{exact:true}).setInputFiles(fixture('DI-01.pdf'))
  const panel=page.getByRole('region',{name:'Automatic GD&T'})
  await expect(panel.getByText(/pages scanned.*frame candidates/)).toBeVisible({timeout:40000})
  const position=panel.getByRole('button',{name:/position · ⌀ 0\.1/})
  await expect(position).toBeVisible()
  await page.getByLabel('Upload CAD',{exact:true}).setInputFiles(fixture('DI-01.step'))
  await expect(page.getByText('Local source loaded · DI-01.step')).toBeVisible({timeout:25000})
  await position.click()
  await expect(panel.getByText('Ordered datums · A')).toBeVisible()
  const cad=page.getByRole('region',{name:'3D design model'})
  await expect(cad).toHaveAttribute('data-highlighted-faces',/\S/)
  await expect(panel.getByText(/Several features match/)).toBeVisible()
  const choices=panel.getByRole('button',{name:/^F-M/})
  assert.ok(await choices.count()>1)
  await choices.first().click()
  assert.equal((await cad.getAttribute('data-highlighted-faces')).split(',').length,1)
  await panel.getByRole('button',{name:'Add to review'}).click()
  await expect(page.getByRole('button',{name:'Confirm selected links'})).toBeEnabled()
  await expect(page.getByRole('button',{name:'Approve requirement',exact:true})).toBeDisabled()
  assert.deepEqual(errors,[])
  console.log('Verified uploaded PDF and STEP, automatic GD&T, repeated-hole ambiguity, highlight and confirmation gate.')
}finally{await browser.close()}
