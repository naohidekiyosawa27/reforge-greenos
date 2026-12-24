import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium, expect} from '@playwright/test'

const url = process.env.GREENOS_NESTING_URL ?? new URL('./Buka-GreenOS.html?view=circular&lang=en', import.meta.url).href
const browser = await chromium.launch({
  channel: 'msedge', headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
})

async function pixel(canvas, [width, height], [x, y]) {
  return await canvas.evaluate((node, args) => {
    const [width, height, x, y] = args
    const scale = Math.min((node.width - 62) / width, (node.height - 62) / height)
    const left = (node.width - width * scale) / 2
    const bottom = (node.height + height * scale) / 2
    const data = node.getContext('2d').getImageData(Math.floor(left + x * scale), Math.floor(bottom - y * scale), 1, 1).data
    return Array.from(data).slice(0, 3)
  }, [width, height, x, y])
}

try {
  const page = await browser.newPage({viewport: {width: 1280, height: 960}, acceptDownloads: true})
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url)
  const panel = page.getByRole('region', {name: 'Nesting benchmark'})
  await expect(page.getByRole('heading', {name: 'Remnant matching'})).toBeVisible()
  const fixtures = panel.getByRole('combobox', {name: 'Nesting fixture'})
  await expect(fixtures.getByRole('option')).toHaveCount(6)
  await expect(fixtures).toHaveValue('concave-notch')
  const baseline = panel.getByRole('group', {name: 'First-fit baseline'})
  const candidate = panel.getByRole('group', {name: 'CP-SAT candidate'})
  await expect(baseline.getByText('25 mm²', {exact: true})).toBeVisible()
  await expect(candidate.getByText('70 mm²', {exact: true})).toBeVisible()
  await expect.poll(() => pixel(baseline.locator('canvas'), [11, 11], [7.5, 7.5])).toEqual([37, 41, 45])
  await expect.poll(() => pixel(candidate.locator('canvas'), [11, 11], [7.5, 7.5])).toEqual([165, 190, 196])
  const part = panel.getByRole('button', {name: 'B', exact: true})
  await part.click()
  await expect(part).toHaveAttribute('aria-pressed', 'true')
  await expect(baseline.getByText('B · Unplaced', {exact: true})).toBeVisible()
  await expect(candidate.getByText('B · (1, 1) mm · 0°', {exact: true})).toBeVisible()
  await part.click()

  const [download] = await Promise.all([
    page.waitForEvent('download'), panel.getByRole('button', {name: 'Export nesting evidence'}).click(),
  ])
  const evidence = JSON.parse(await readFile(await download.path(), 'utf8'))
  assert.equal(download.suggestedFilename(), 'reforge-nesting-concave-notch.json')
  assert.equal(evidence.review_only, true)
  assert.equal(evidence.fixture.id, evidence.result.id)
  assert.equal(evidence.result.cp_sat.placed_area_mm2, 70)
  assert.equal(evidence.result.first_fit.placed_area_mm2, 25)
  assert.match(evidence.fixture_collection_sha256, /^[a-f0-9]{64}$/)
  if (process.env.NESTING_SCREENSHOT) {
    await panel.screenshot({path: process.env.NESTING_SCREENSHOT})
  }
  await fixtures.selectOption('hole-clearance')
  await expect.poll(() => pixel(candidate.locator('canvas'), [10, 10], [3.5, 3.5])).toEqual([37, 41, 45])
  await expect.poll(() => pixel(candidate.locator('canvas'), [10, 10], [5, 5])).toEqual([169, 165, 199])
  await fixtures.selectOption('rotation-required')
  await panel.getByRole('button', {name: 'A', exact: true}).click()
  await expect(candidate.getByText('A · (1, 1) mm · 90°', {exact: true})).toBeVisible()
  await fixtures.selectOption('oversize')
  await expect(candidate.getByText('0 / 1', {exact: true})).toBeVisible()
  await expect(candidate.getByText('0 mm²', {exact: true})).toBeVisible()

  for (const [lang, name] of [['id', 'Benchmark Nesting'], ['ja', 'ネスティングベンチマーク']]) {
    const localized = new URL(url)
    localized.searchParams.set('lang', lang)
    await page.setViewportSize({width: 390, height: 844})
    await page.goto(localized.href)
    const benchmark = page.getByRole('region', {name})
    await expect(benchmark.getByRole('combobox')).toBeVisible()
    const [first, second] = await benchmark.locator('canvas').evaluateAll(nodes =>
      nodes.map(node => ({top: node.getBoundingClientRect().top, width: node.getBoundingClientRect().width}))
    )
    assert.ok(first.top < second.top && first.width <= 390 && second.width <= 390, lang)
  }
  assert.deepEqual(errors, [])
  console.log('Nesting replay, geometry pixels, JSON evidence, and mobile locales passed.')
} finally {
  await browser.close()
}
