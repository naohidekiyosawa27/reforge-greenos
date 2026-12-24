import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, expect } from '@playwright/test'

const staticBuild=process.argv.includes('--static')
const entry = new URL(staticBuild?'https://greenos.local.test/?view=setup':'./Buka-GreenOS.html?view=setup',import.meta.url)

async function checkLayout(page) {
  const dimensions = await page.evaluate(() => ({
    width: window.innerWidth,
    content: document.documentElement.scrollWidth,
  }))
  assert.ok(dimensions.content <= dimensions.width,
    `Horizontal overflow: ${dimensions.content}px at ${dimensions.width}px`)
}

async function capture(page, name) {
  await page.evaluate(async () => {
    await document.fonts.ready
    window.scrollTo(0, 0)
  })
  await checkLayout(page)
  await page.screenshot({ path: `setup-${name}.png`, animations: 'disabled' })
}

async function downloadJson(page, control) {
  const [download] = await Promise.all([page.waitForEvent('download'), control.click()])
  assert.equal(await download.failure(), null)
  return JSON.parse(await readFile(await download.path(), 'utf8'))
}

function button(page, name) {
  return page.getByRole('button', { name, exact: true })
}

async function checkNavigation(page) {
  for (const name of ['Path studio', 'Universal Compiler', 'Edge telemetry',
    'Circular materials', 'Resource AI', 'Setup Studio']) {
    await button(page, name).click()
    await expect(page.getByRole('heading', { name, exact: true, level: 1 }).first()).toBeVisible()
  }
}

// Center the selected fixture in top view and locate its red X handle in the
// rendered image. This drives the real pointer interaction without scene hooks.
async function dragFixture(page, studio, sheet) {
  const setup = (await sheet()).candidate
  const axis = studio.getByLabel('X · mm',{exact:true})
  for (const [i,label] of ['X · mm','Y · mm'].entries()) {
    const input = studio.getByLabel(label,{exact:true})
    await input.fill(String(setup.bedDimensionsMm[i]/2))
    await input.press('Enter')
  }
  await button(studio,'Top').click()
  const canvas = studio.locator('canvas')
  await canvas.scrollIntoViewIfNeeded()
  let handle
  await expect.poll(async () => {
    const png = await canvas.screenshot()
    handle = await page.evaluate(async data => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + data
      await image.decode()
      const buffer = document.createElement('canvas')
      buffer.width = image.width
      buffer.height = image.height
      const ctx = buffer.getContext('2d')
      ctx.drawImage(image,0,0)
      const {width,height} = buffer
      const pixels = ctx.getImageData(0,0,width,height).data
      for (let x=Math.floor(width/2)+8; x<width/2+70 && x<width; x++) {
        for (let y=Math.floor(height/2)-3; y<=height/2+3; y++) {
          const i = 4*(y*width+x)
          if (pixels[i]>160 && pixels[i+1]<125 && pixels[i+2]<125)
            return {x:x/width,y:y/height}
        }
      }
      return null
    },png.toString('base64'))
    return !!handle
  },{message:'X translation handle is rendered in top view'}).toBe(true)
  const box = await canvas.boundingBox()
  const x = box.x + box.width*handle.x
  const y = box.y + box.height*handle.y
  const before = await axis.inputValue()
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+52,y,{steps:12})
  await page.mouse.up()
  await expect(axis).not.toHaveValue(before)
  const after = (await sheet()).candidate
  assert.equal(after.fixtures[0].pose.translationMm[0],Number(await axis.inputValue()))
  await button(studio,'Iso').click()
}

async function desktop(page) {
  const studio = page.locator('.setup-studio')
  const field = name => studio.getByLabel(name, { exact: true })
  const action = name => button(studio, name)
  const process = field('Process')
  const chooseFixture = () => field('Selected object').selectOption('fixture-1')
  const axis = field('X · mm')
  const sheet = () => downloadJson(page, action('Export JSON'))
  await expect(process).toHaveValue('cnc')
  const ids = new Set()
  for (const [mode, prefix, count] of [['laser','L',10], ['welding','W',20], ['cnc','C',20]]) {
    await process.selectOption(mode)
    await expect(studio.locator('canvas').first()).toBeVisible()
    await expect(studio).toContainText('generic-' + mode)
    await action('Run Auto Position').click()
    await expect(studio.getByText('Candidate ready for review.',{exact:false})).toBeVisible({timeout:60000})
    const solved=await sheet()
    assert.ok(solved.diagnostics.feasibleCount>0)
    assert.equal(solved.constraints.some(row=>row.status==='fail'),false)
    await capture(page,mode)
    const geometry=field('Demo geometry')
    await geometry.selectOption({index:1})
    assert.notEqual((await sheet()).candidate.geometryId,solved.candidate.geometryId)
    await geometry.selectOption({index:0})
    await chooseFixture()
    const preset = field('Fixture preset')
    const values = await preset.locator('option').evaluateAll(options => options.map(o => o.value))
    assert.equal(values.length, count)
    for (const value of values) {
      assert.ok(value.startsWith(prefix))
      await preset.selectOption(value)
      await expect(preset).toHaveValue(value)
      ids.add(value)
    }
  }
  assert.equal(ids.size, 50)
  await process.selectOption('laser')
  await process.selectOption('cnc')
  await chooseFixture()
  await dragFixture(page, studio, sheet)
  await process.selectOption('laser')
  await process.selectOption('cnc')
  await chooseFixture()
  const initial = await axis.inputValue()
  const moved = String(Number(initial) + 10)
  await axis.fill(moved)
  await axis.press('Enter')
  await action('Baseline').click()
  await expect(axis).toBeDisabled()
  await expect(axis).toHaveValue(initial)
  await action('Candidate').click()
  await expect(axis).toHaveValue(moved)
  await action('Undo').click()
  await expect(axis).toHaveValue(initial)
  await action('Redo').click()
  await expect(axis).toHaveValue(moved)
  const saved = await sheet()
  assert.equal(saved.candidate.fixtures[0].pose.translationMm[0], Number(moved))
  assert.equal(saved.baseline.fixtures[0].pose.translationMm[0], Number(initial))
  await action('Save setup').click()
  await process.selectOption('laser')
  await action('Load saved setup').click()
  await expect(process).toHaveValue('cnc')
  await chooseFixture()
  await expect(axis).toHaveValue(moved)
  async function restore() {
    await field('Import setup file').setInputFiles({
      name: 'setup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(saved)),
    })
    await expect(studio.getByRole('status')).toContainText(/import|loaded/i)
  }
  await process.selectOption('welding')
  await restore()
  const imported = await sheet()
  assert.deepEqual(imported.baseline, saved.baseline)
  assert.deepEqual({...imported.candidate, revision:saved.candidate.revision}, saved.candidate)
  assert.deepEqual(imported.evidence,saved.evidence)
  assert.equal(imported.evidence.geometry,'synthetic')
  assert.equal(imported.evidence.fixtureRatings,'unknown')
  assert.equal(imported.reviewStatus,'engineer review required')
  async function search() {
    await action('Run Auto Position').click()
    await expect(studio.getByText(/evaluated\s+[1-9]\d*/i)).toBeVisible({timeout:60000})
    const result = await sheet()
    assert.ok(result.diagnostics.evaluatedCount > 0)
    return { workpiece: result.candidate.workpiecePose, fixtures: result.candidate.fixtures,
      metrics: result.metrics, evaluated: result.diagnostics.evaluatedCount,
      comparison: await studio.locator('.su-table').first().innerText() }
  }
  const first = await search()
  await restore()
  assert.deepEqual(await search(), first)
  await expect(studio).not.toContainText(/\bNaN\b/)
  await capture(page, 'desktop')
  // Invoke the print control, then inspect the same sheet under print media.
  await page.evaluate(() => { window.print = () => { document.body.dataset.printCalled = 'yes' } })
  await action('Print setup sheet').click()
  await expect(page.locator('body')).toHaveAttribute('data-print-called','yes')
  await page.emulateMedia({media:'print'})
  const print = page.locator('.su-print-sheet')
  await expect(print).toBeVisible()
  for (const text of [/engineer review required/i, /assumptions/i, /review pending/i])
    await expect(print).toContainText(text)
  await page.emulateMedia({media:'screen'})
  const current = (await sheet()).candidate
  await action('Send to Path AI').click()
  const report = await downloadJson(page, button(page,'Export report'))
  assert.equal(report.setupReview.setupId, current.id)
  assert.equal(report.setupReview.setupRevision, current.revision)
  assert.ok(report.setupReview.operations.length > 0 && report.setupReview.keepOutVolumes.length > 0)
  await button(page,'Universal Compiler').click()
  await expect(page.getByText('Setup motion records · mm',{exact:true})).toBeVisible()
  await button(page,'Resource AI').click()
  await expect(page.getByText('Modelled setup energy / batch',{exact:false})).toBeVisible()
  await button(page,'Edge telemetry').click()
  await expect(page.getByText('Setup event log',{exact:false})).toBeVisible()
  await button(page,'Circular materials').click()
  await expect(page.getByText('Stock dimensions',{exact:false})).toBeVisible()
  await button(page,'Setup Studio').click()
  await chooseFixture()
  await axis.fill(String(Number(await axis.inputValue()) + 1))
  await axis.press('Enter')
  await button(page,'Path studio').click()
  assert.equal((await downloadJson(page,button(page,'Export report'))).setupReview,null)
  await checkNavigation(page)
}

async function mobile(page) {
  const studio = page.locator('.setup-studio')
  await expect(studio.getByRole('heading',{name:'Fixture builder'})).toBeVisible()
  await studio.getByLabel('Process',{exact:true}).selectOption('laser')
  await expect(studio.locator('canvas').first()).toBeVisible()
  await button(page,'日本語').click()
  await expect(studio).toHaveAttribute('lang','ja')
  await expect(studio.getByLabel('加工方式',{exact:true})).toHaveValue('laser')
  await expect(button(studio,'自動配置を実行')).toBeEnabled()
  await capture(page, 'mobile')
}

async function runDevice(browser, name, viewport, exercise) {
  const mobile = name === 'mobile'
  const context = await browser.newContext({
    viewport, isMobile: mobile, hasTouch: mobile, offline: entry.protocol==='file:', acceptDownloads: true,
  })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => {
      if (/^https?:/i.test(request.url()) && new URL(request.url()).origin!==entry.origin)
        errors.push(`External request: ${new URL(request.url()).origin}`)
    })
    if(staticBuild){
      const root=resolve(fileURLToPath(new URL('./dist/',import.meta.url)))
      const headers=JSON.parse(await readFile(new URL('./hosting-headers.json',import.meta.url),'utf8'))
      await context.route('**/*',route=>{
        const url=new URL(route.request().url())
        const target=resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)))
        if(url.origin!==entry.origin||!target.startsWith(root+sep))return route.abort()
        return route.fulfill({path:target,headers})
      })
    }
    await page.goto(entry.href)
    await exercise(page)
    assert.deepEqual(errors, [], `${name} browser errors or external dependencies`)
    console.log(`PASS ${name} ${entry.protocol==='file:'?'offline':'static'} SetupStudio`)
  } finally {
    await context.close()
  }
}

const browser = await chromium.launch({
  channel: 'msedge', headless: true,
  args: ['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'],
})
try {
  await runDevice(browser,'desktop',{width:1440,height:900},desktop)
  await runDevice(browser,'mobile',{width:390,height:844},mobile)
} finally {
  await browser.close()
}
